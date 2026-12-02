import type { InferenceNodeMetrics } from '~/api/metricsTypes';
import type { LoadProgress } from '~/api/modelControl';
import type { InferenceModel, NodeView } from '~/api/types';
import { num, percent } from '~/format';
import { phaseWords, stepPercent } from '~/modelControl/progress';

import { cardsLine, gpuIds, metricsFor, poolHosts, type PoolHost } from './gpuPool';
import { compareNodes, GROUP, type Group } from './nodeOrder';
import { sumKnown } from './serviceMath';

/**
 * The rows of the Inference nodes table: one per inference host, the resource
 * manager's report (cards, models, which GPUs each model holds) joined to the
 * fleet metrics (GPU use now), either side alone if the other is missing.
 */

/** One model on one node: its state and the GPUs it holds. */
export interface Instance {
  key: string;
  name: string;
  bucket: string;
  version: string;
  status: string;
  /** Phase and download progress while it loads, when the node reports them. */
  load: LoadProgress;
  /** The GPU ids it holds; null when the node does not say. */
  gpuIds: string[] | null;
  /** True when the node has the same name twice (another bucket or version), so the line adds both. */
  ambiguous: boolean;
  /**
   * Set when the host under the node is going or gone: the node's last report
   * (Ready, Loading) is then stale. `stopping` reads "Stopping", `stopped` reads
   * "was loaded", dimmed.
   */
  stale?: 'stopping' | 'stopped';
}

/** One GPU of a node. */
export interface GpuRow {
  /** The runtime's device id, the number people pick when mapping GPUs: 0-based. */
  id: string;
  card: string | null;
  uuid: string | null;
  utilization: number | null;
  usedBytes: number | null;
  totalBytes: number | null;
  /** The instances holding it; [] is free; null when the node does not say. */
  holders: Instance[] | null;
}

export interface NodeRow {
  key: string;
  name: string;
  /** What goes under the name: the node id when the name is a host name. */
  sub: string | null;
  provider: string | null;
  /** "1 × H100 80GB", or "" for a host with no GPU. */
  cards: string;
  /** A host with an inference runtime and no GPU: it passes requests on to a remote API. */
  remote: boolean;
  /** The resource manager reports this host, so its key is a node id model control can address. */
  managed: boolean;
  /** Up or down; null when neither the metrics nor the resource manager say. */
  up: boolean | null;
  version: string | null;
  lastSeen: string | null;
  /** Requests in flight now, over the node's models. */
  inFlight: number;
  /** When the cluster first saw the node, if it says; orders nodes newest first. */
  since: string | null;
  instances: Instance[];
  gpus: GpuRow[];
}

/** Model states in words: "ready" -> "Ready", "not_ready" -> "Not ready". */
export function stateWords(status: string): string {
  return status ? status[0].toUpperCase() + status.slice(1).replace(/_/g, ' ') : 'No status';
}

/** Up from the fleet metrics; the resource manager's health (its report age) when the metrics have no reading. */
export function nodeUp(healthy: boolean | null, metrics: Pick<InferenceNodeMetrics, 'up'> | null): boolean | null {
  return metrics?.up ?? healthy;
}

/**
 * Whether a model a node reports is an instance on that node. A resource agent
 * lists its whole catalogue as `pending` models with no GPUs next to the ones it
 * runs; those are catalogue entries, not instances. An instance is loading,
 * ready, unloading, degraded or in error, or holds GPUs.
 */
export function isInstance(m: Pick<InferenceModel, 'status' | 'device_ids'>): boolean {
  return INSTANCE_STATES.has(m.status) || (Array.isArray(m.device_ids) && m.device_ids.length > 0);
}

const INSTANCE_STATES = new Set(['loading', 'ready', 'unloading', 'degraded', 'error']);

function instances(n: NodeView, host: PoolHost): Instance[] {
  const models = (n.inference?.models ?? []).filter(isInstance);
  const names = new Map<string, number>();
  for (const m of models) names.set(m.name, (names.get(m.name) ?? 0) + 1);
  return models.map((m) => {
    const ids = Array.isArray(m.device_ids) && m.device_ids.length > 0 ? [...m.device_ids] : null;
    return {
      key: `${m.bucket}/${m.name}/${m.version}`,
      name: m.name,
      bucket: m.bucket,
      version: m.version,
      status: m.status,
      load: {
        phase: m.phase,
        phase_started_at: m.phase_started_at,
        progress: m.progress,
        engine_log_tail: m.engine_log_tail,
        step: m.step,
        step_done: m.step_done,
        step_total: m.step_total,
        last_line: m.last_line,
        last_output_at: m.last_output_at,
        error: m.error,
        error_detail: m.error_detail,
      },
      // A host that cannot say what each GPU holds does not say it per model either.
      gpuIds: host.known || ids ? ids : null,
      ambiguous: (names.get(m.name) ?? 0) > 1,
    };
  });
}

/** One row per inference host, then hosts only the metrics know; by name. */
export function nodeRows(nodes: readonly NodeView[], metrics: readonly InferenceNodeMetrics[]): NodeRow[] {
  const hosts = poolHosts(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const used = new Set<InferenceNodeMetrics>();
  const rows = hosts.map((h): NodeRow => {
    const n = byId.get(h.node) as NodeView;
    const m = metricsFor(h, metrics);
    if (m) used.add(m);
    const up = nodeUp(h.healthy, m);
    const inst = instances(n, h).map((i): Instance => (up === false ? { ...i, stale: 'stopped' } : i));
    return {
      key: h.node,
      name: h.host,
      sub: h.host !== h.node ? h.node : null,
      provider: h.provider,
      cards: cardsLine(h),
      remote: h.gpus.length === 0,
      managed: true,
      up,
      version: m?.version ?? null,
      lastSeen: m?.last_seen ?? n.last_seen,
      inFlight: sumKnown((n.inference?.models ?? []).filter(isInstance).map((x) => x.in_flight)) ?? 0,
      since: n.first_seen ?? null,
      instances: inst,
      gpus: h.gpus.map((g, i): GpuRow => {
        const gm = m?.gpus[i];
        const dev = n.inference?.devices[i];
        return {
          id: g.id,
          card: g.card,
          uuid: gm?.id ?? null,
          utilization: gm?.utilization ?? null,
          usedBytes: gm?.memory_used_bytes ?? dev?.vram_used_bytes ?? null,
          totalBytes: gm?.memory_total_bytes ?? (g.vramTotalBytes || null),
          holders: g.models === null ? null : inst.filter((x) => x.gpuIds?.includes(g.id) && holdsMemory(x.status)),
        };
      }),
    };
  });
  for (const m of metrics) {
    if (used.has(m)) continue;
    rows.push({
      key: m.node,
      name: m.node,
      sub: null,
      provider: null,
      cards: '',
      remote: false,
      managed: false,
      up: m.up,
      version: m.version,
      lastSeen: m.last_seen,
      inFlight: 0,
      since: null,
      instances: [],
      gpus: m.gpus.map((g, i) => ({
        id: `${i}`,
        card: null,
        uuid: g.id,
        utilization: g.utilization,
        usedBytes: g.memory_used_bytes,
        totalBytes: g.memory_total_bytes,
        holders: null,
      })),
    });
  }
  return rows.sort((a, b) => compareNodes(nodeOrder(a), nodeOrder(b)));
}

/**
 * Where a node sorts in a table of nodes: serving; loading (up with every model
 * still loading); booting (not known yet); down. A node the resource manager
 * reports has no stopped state of its own; a provider's host does (see `hostGroup`).
 */
export function nodeGroup(r: Pick<NodeRow, 'up' | 'instances'>): Group {
  if (r.up === false) return GROUP.down;
  if (r.up === null) return GROUP.booting;
  const busy =
    r.instances.length > 0 && r.instances.every((i) => i.load.phase === 'downloading' || i.load.phase === 'loading');
  return busy ? GROUP.loading : GROUP.serving;
}

/** A node row as the shared order sees it. */
export const nodeOrder = (r: NodeRow) => ({
  group: nodeGroup(r),
  inFlight: r.inFlight,
  since: r.since,
  name: r.name,
  key: r.key,
});

const HOLDING = new Set(['loading', 'ready', 'unloading']);
const holdsMemory = (status: string) => HOLDING.has(status);

/** An instance's state in words: the load phase while it loads (when reported), else its status. */
export function instanceState(i: Pick<Instance, 'status' | 'load' | 'stale'>): string {
  if (i.stale === 'stopping') return 'Stopping';
  if (i.stale === 'stopped') return 'was loaded';
  return phaseWords(i.load) ?? stateWords(i.status);
}

/** The engine's step counter as a 0 to 100 bar while the instance loads; null when it has none (or the instance is stale). */
export function instanceBar(i: Pick<Instance, 'load' | 'stale'>): number | null {
  return i.stale || i.load.phase !== 'loading' ? null : stepPercent(i.load);
}

/** The row with its instances marked stale: its host is stopping or stopped, so the node's last report no longer holds. */
export function markStale(r: NodeRow, stale: 'stopping' | 'stopped' | null): NodeRow {
  if (!stale || r.instances.length === 0) return r;
  const by = new Map(r.instances.map((i) => [i.key, { ...i, stale }]));
  return {
    ...r,
    instances: r.instances.map((i) => by.get(i.key) as Instance),
    gpus: r.gpus.map((g) => ({ ...g, holders: g.holders && g.holders.map((h) => by.get(h.key) ?? h) })),
  };
}

/** A model instance as name, state and GPUs: "GPUs not reported" when the node does not say, none for a remote host or a model not placed yet. */
export function instanceLine(i: Instance, gpuHost: boolean): { name: string; state: string; gpus: string | null } {
  const name = i.ambiguous ? `${i.name} ${i.version}` : i.name;
  if (!gpuHost) return { name, state: instanceState(i), gpus: null };
  const gpus = i.gpuIds ? `GPU ${gpuIds(i.gpuIds)}` : holdsMemory(i.status) ? 'GPUs not reported' : null;
  return { name, state: instanceState(i), gpus };
}

/** "GPU 0" for the id the runtime gives the GPU. */
export const gpuName = (id: string) => `GPU ${id}`;

/** Memory over the GPUs that report both used and total, so the two compare; null when none does. */
export function vramTotals(gpus: readonly GpuRow[]): { used: number; total: number } | null {
  const both = gpus.filter((g) => g.usedBytes !== null && g.totalBytes !== null);
  if (both.length === 0) return null;
  return { used: sumKnown(both.map((g) => g.usedBytes)) ?? 0, total: sumKnown(both.map((g) => g.totalBytes)) ?? 0 };
}

/** Mean utilisation of the GPUs that report one (a share, 0 to 1); null when none does. */
export function meanUtilisation(gpus: readonly GpuRow[]): number | null {
  const known = gpus.map((g) => g.utilization).filter((u): u is number => u !== null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) / known.length;
}

/** The GPU use cell: mean utilisation (a share, 0 to 1) and memory used and total in GB; null when no GPU reports either. */
export function gpuUse(gpus: readonly GpuRow[]): { share: number; text: string } | null {
  const mean = meanUtilisation(gpus);
  const v = vramTotals(gpus);
  if (mean === null && !v) return null;
  const gb = (n: number) => num(n / 1e9, 0);
  const parts = [mean === null ? '' : percent(mean, 1), v ? `${gb(v.used)}/${gb(v.total)} GB` : ''];
  return { share: mean ?? 0, text: parts.filter(Boolean).join(' · ') };
}

/**
 * Whether a row gets model-control buttons, and whether they are disabled:
 * only a GPU host the resource manager reports has them (a remote API host has
 * no GPUs to place a model on, a metrics-only row has no node id); anything
 * but a node known to be up is offline.
 */
export function modelControls(r: Pick<NodeRow, 'managed' | 'remote' | 'up'>): { show: boolean; offline: boolean } {
  return { show: r.managed && !r.remote, offline: r.up !== true };
}

/** The row `?node=` points at, or null when no row has that key (the page then expands nothing). */
export function rowToOpen(rows: readonly Pick<NodeRow, 'key'>[], node: string | null): string | null {
  return node !== null && rows.some((r) => r.key === node) ? node : null;
}
