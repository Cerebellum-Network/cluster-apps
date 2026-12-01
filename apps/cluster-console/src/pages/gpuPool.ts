import type { InferenceNodeMetrics } from '~/api/metricsTypes';
import type { NodeView } from '~/api/types';

/**
 * The GPU pool behind the Inference page: which GPU of which host holds which
 * model, and which are free. Built from the resource manager's node reports
 * (`/nodes`). A host whose runtime does not say which GPUs a model holds is
 * "not known": its GPUs are neither counted as holding nor as free.
 */

/**
 * Model states that keep GPU memory. A model in error holds none. A pending
 * model is queued and has not been placed on a GPU yet, so it holds none.
 */
const HOLDING = new Set(['loading', 'ready', 'unloading']);

export interface PoolGpu {
  id: string;
  /** Short card name, or null when the host does not report one. */
  card: string | null;
  vramTotalBytes: number;
  /** Models holding this GPU; null when the host does not report where its models run. */
  models: string[] | null;
  /** The same models as bucket/name/version keys, for telling apart one name in two buckets. */
  modelKeys: string[] | null;
}

export interface PoolHost {
  node: string;
  host: string;
  /** The operator or cloud the host is rented from, as the node reports it. */
  provider: string | null;
  healthy: boolean;
  gpus: PoolGpu[];
  /** The models holding GPU memory on this host, whether or not it says which GPUs. */
  models: PoolModel[];
  /**
   * True when the host can say what each of its GPUs holds: it is healthy and
   * every loaded model names its GPUs, or it has no GPU at all. A host that
   * is not healthy, or whose runtime is older, is not known.
   */
  known: boolean;
}

export interface PoolModel {
  /** bucket/name/version, the key the Inference page joins models by. */
  key: string;
  name: string;
  bucket: string;
  version: string;
}

/** "NVIDIA H100 80GB HBM3" -> "H100 80GB"; a name it cannot shorten is kept whole. */
export function cardLabel(model: string | null | undefined): string | null {
  const raw = (model ?? '').trim();
  if (!raw) return null;
  const short = raw
    .replace(/^(NVIDIA|GeForce|Tesla|Quadro)\s+/i, '')
    .replace(/(?<!\S)(HBM\d\w*|PCIe|SXM\d*|NVL|Server Edition|Workstation Edition|Max-Q|Blackwell)(?!\S)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return short || raw;
}

const modelKey = (m: { bucket: string; name: string; version: string }) => `${m.bucket}/${m.name}/${m.version}`;

const holds = (status: string) => HOLDING.has(status);

/** The GPU hosts: every node that reports an inference module, by name. */
export function poolHosts(nodes: readonly NodeView[]): PoolHost[] {
  const hosts: PoolHost[] = [];
  for (const n of nodes) {
    const inf = n.inference;
    if (!inf) continue;
    const loaded = inf.models.filter((m) => holds(m.status));
    // A loaded model sits on at least one GPU, so an empty list is as
    // unreported as a missing one. Idle hosts need no ids to be known.
    const named = loaded.every((m) => Array.isArray(m.device_ids) && m.device_ids.length > 0);
    const known =
      n.healthy &&
      (inf.devices.length === 0 || (named && (loaded.length === 0 || inf.devices.every((d) => !!d.device_id))));
    const gpus = inf.devices.map((d, i): PoolGpu => {
      const id = d.device_id || `${i}`;
      const onGpu = known ? loaded.filter((m) => m.device_ids?.includes(id)) : null;
      return {
        id,
        card: cardLabel(d.model),
        vramTotalBytes: d.vram_total_bytes,
        models: onGpu?.map((m) => m.name) ?? null,
        modelKeys: onGpu?.map(modelKey) ?? null,
      };
    });
    hosts.push({
      node: n.id,
      host: n.host || n.id,
      provider: inf.provider || null,
      healthy: n.healthy,
      gpus,
      models: loaded.map((m) => ({ key: modelKey(m), name: m.name, bucket: m.bucket, version: m.version })),
      known,
    });
  }
  return hosts.sort((a, b) => a.host.localeCompare(b.host) || a.node.localeCompare(b.node));
}

export interface Capacity {
  holding: number;
  free: number;
  /** GPUs on hosts that do not say which they use. */
  unknown: number;
  total: number;
}

const empty = (): Capacity => ({ holding: 0, free: 0, unknown: 0, total: 0 });

function add(c: Capacity, g: PoolGpu) {
  c.total += 1;
  if (g.models === null) c.unknown += 1;
  else if (g.models.length > 0) c.holding += 1;
  else c.free += 1;
}

/** GPUs holding a model, free, and not known, across the pool. */
export function poolCapacity(hosts: readonly PoolHost[]): Capacity {
  const c = empty();
  for (const h of hosts) for (const g of h.gpus) add(c, g);
  return c;
}

export interface CardCapacity extends Capacity {
  /** The card, or null for GPUs whose host reports none. */
  card: string | null;
}

/** The same counts per card type, the most GPUs first. */
export function capacityByCard(hosts: readonly PoolHost[]): CardCapacity[] {
  const by = new Map<string, CardCapacity>();
  for (const h of hosts) {
    for (const g of h.gpus) {
      const key = g.card ?? '';
      const c = by.get(key) ?? { ...empty(), card: g.card };
      add(c, g);
      by.set(key, c);
    }
  }
  return [...by.values()].sort((a, b) => b.total - a.total || (a.card ?? '').localeCompare(b.card ?? ''));
}

export interface GridModel {
  key: string;
  name: string;
  bucket: string;
  version: string;
  /** True when another row has the same name, so the row needs its bucket and version to be told apart. */
  ambiguous: boolean;
  /**
   * Per host (same order as the hosts): the GPU ids holding it, [] when the
   * host does not serve it or has no GPU, null when the host serves it but
   * does not say which GPUs.
   */
  cells: (string[] | null)[];
}

export interface PoolGrid {
  models: GridModel[];
  /** Per host: the free GPU ids, or null when that host does not say. */
  free: (string[] | null)[];
}

/** Models down, hosts across. Rows are bucket, name and version, from what the hosts load. */
export function poolGrid(hosts: readonly PoolHost[]): PoolGrid {
  const byKey = new Map<string, PoolModel>();
  for (const h of hosts) for (const m of h.models) byKey.set(m.key, m);
  const rows = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  const names = new Map<string, number>();
  for (const m of rows) names.set(m.name, (names.get(m.name) ?? 0) + 1);
  const models = rows.map(
    (m): GridModel => ({
      ...m,
      ambiguous: (names.get(m.name) ?? 0) > 1,
      cells: hosts.map((h) => {
        if (!h.models.some((x) => x.key === m.key)) return [];
        return h.known ? h.gpus.filter((g) => g.modelKeys?.includes(m.key)).map((g) => g.id) : null;
      }),
    }),
  );
  return {
    models,
    free: hosts.map((h) => (h.known ? h.gpus.filter((g) => g.models?.length === 0).map((g) => g.id) : null)),
  };
}

/** GPU ids as a short list: ["0","1","2","5"] -> "0–2, 5"; ids that are not numbers are listed. */
export function gpuIds(ids: readonly string[]): string {
  const nums = ids.map(Number);
  if (nums.some((n) => !Number.isInteger(n))) return ids.join(', ');
  const sorted = [...nums].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return parts.join(', ');
}

/** "8 × H100 80GB", "2 × H100 80GB, 1 × RTX PRO 6000"; empty when the host has no GPU. */
export function cardsLine(h: Pick<PoolHost, 'gpus'>): string {
  const count = new Map<string, number>();
  for (const g of h.gpus) count.set(g.card ?? 'Unnamed card', (count.get(g.card ?? 'Unnamed card') ?? 0) + 1);
  return [...count].map(([card, n]) => `${n} × ${card}`).join(', ');
}

/** A host's fleet metrics (GPU use now), matched by node id or host name. */
export function metricsFor(h: Pick<PoolHost, 'node' | 'host'>, metrics: readonly InferenceNodeMetrics[]) {
  return metrics.find((m) => m.node === h.node || m.node === h.host) ?? null;
}
