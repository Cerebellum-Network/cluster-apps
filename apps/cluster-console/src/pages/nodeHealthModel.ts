import type { NodeEarning, NodeEarnings, NodeHour, NodeUsed } from '~/api/earnings';
import type { GPULoad, HourLoad, Machine } from '~/api/join';
import type { Tone } from '~/components/ui';
import { bytes, plural } from '~/format';

/**
 * How one of the provider's nodes is doing, for My nodes: its work and
 * earnings (GET /earnings/nodes) and its machine's load (GET
 * /invites/mine/:id/load). A figure with no source is left out, not guessed.
 */

const HOUR = 3_600_000;

/** The node's part of the earnings; null before they are read or when it has no work recorded. */
export const earningOf = (all: NodeEarnings | null, nodeKey: string | null): NodeEarning | null =>
  all?.nodes.find((n) => n.node_key === nodeKey) ?? null;

export const requests = (u: NodeUsed) => u.puts + u.gets;

const computed = (u: NodeUsed) => u.cpu_units > 0 || u.ram_units > 0 || u.gpu_units > 0;

/** A node's work in a cell: the data it moved, in and out, and the requests it served. */
export function workText(u: NodeUsed): { main: string; sub: string } {
  return { main: bytes(u.transferred_bytes), sub: plural(requests(u), 'request') };
}

export interface KindRow {
  kind: string;
  used: string;
  earned: string;
}

/** Earned by kind of work: one row per kind the cluster pays for; compute only when the node did any. */
export function kindRows(n: NodeEarning): KindRow[] {
  const rows = [
    { kind: 'Requests', used: plural(requests(n.used), 'request'), earned: n.earned_by.requests },
    { kind: 'Storage', used: `${bytes(n.used.stored_bytes)} written`, earned: n.earned_by.storage },
    { kind: 'Delivery', used: `${bytes(n.used.transferred_bytes)} moved`, earned: n.earned_by.delivery },
  ];
  if (computed(n.used) || n.earned_by.compute !== '0')
    rows.push({ kind: 'Compute', used: '—', earned: n.earned_by.compute });
  return rows;
}

export const PAYOUT: Record<NodeHour['payout'], [Tone, string]> = {
  paid: ['success', 'Paid'],
  verifying: ['primary', 'Verifying'],
  unpaid: ['neutral', 'Nothing due'],
};

/** The machine's disk: what is used of it, GB; null when the agent does not report its size. */
export function disk(m: Machine): { usedGB: number; totalGB: number } | null {
  const total = m.report.load?.disk_total_gb;
  const free = m.report.hardware?.disk_free_gb;
  return total && free !== undefined ? { usedGB: Math.max(0, total - free), totalGB: total } : null;
}

/** The clock hours of the window, ms, oldest first, up to the current one. */
export function hourStarts(hours: number, now: number): number[] {
  const last = Math.floor(now / HOUR) * HOUR;
  return Array.from({ length: hours }, (_, i) => last - (hours - 1 - i) * HOUR);
}

/** One measure at each of the hours; null where no load was reported: unknown, not zero. */
export function valuesAt(
  starts: number[],
  hours: HourLoad[] | undefined,
  value: (h: HourLoad) => number | undefined,
): (number | null)[] {
  const by = new Map((hours ?? []).map((h) => [Date.parse(h.hour), h]));
  return starts.map((t) => {
    const h = by.get(t);
    return h ? (value(h) ?? null) : null;
  });
}

/** The mean of the known values; null when there is none. */
export function mean(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, v) => a + v, 0) / known.length : null;
}

export interface GPURow {
  index: number;
  name: string;
  /** null: the GPU does not say how busy it is, or the machine's agent is older. */
  load: GPULoad | null;
}

/**
 * Every GPU of the machine: the ones that report their load, then the ones
 * known only by name. Hardware lists names in nvidia-smi's order, which is the
 * index.
 */
export function gpuRows(m: Machine): GPURow[] {
  const loads = new Map((m.report.load?.gpus ?? []).map((g) => [g.index, g]));
  const named = (m.report.hardware?.gpus ?? []).map((name, index) => ({
    index,
    name: loads.get(index)?.name ?? name,
    load: loads.get(index) ?? null,
  }));
  const extra = [...loads.values()]
    .filter((g) => g.index >= named.length)
    .map((g) => ({ index: g.index, name: g.name, load: g }));
  return [...named, ...extra].sort((a, b) => a.index - b.index);
}

export const perSecond = (n: number) => `${bytes(n)}/s`;

/** A share in percent: one decimal below 10, so a quiet machine does not read as 0. */
export const share = (pct: number) => `${pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%`;

/** How long the machine has been on. */
export function onFor(s: number): string {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 48 * 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86_400)} days`;
}
