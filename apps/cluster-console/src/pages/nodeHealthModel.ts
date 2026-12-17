import type { NodeEarning, NodeEarnings, NodeHour, NodeUsed } from '~/api/earnings';
import type { HourLoad, Machine } from '~/api/join';
import type { Tone } from '~/components/ui';
import { bytes, plural } from '~/format';

/**
 * How one of the provider's nodes is doing, for My nodes: its work and
 * earnings (GET /earnings/nodes) and its machine's load (GET
 * /invites/mine/all). A figure with no source is left out, not guessed.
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

export interface Bar {
  /** The clock hour it stands for, ISO. */
  hour: string;
  /** null: no load reported in that hour. */
  value: number | null;
  text: string;
}

/** One bar per clock hour, the last 24 up to the current one; an hour with no load stays, as a gap. */
export function hourBars(
  hours: HourLoad[] | undefined,
  now: number,
  value: (h: HourLoad) => number,
  text: (h: HourLoad) => string,
): Bar[] {
  const by = new Map((hours ?? []).map((h) => [Date.parse(h.hour), h]));
  const last = Math.floor(now / HOUR) * HOUR;
  return Array.from({ length: 24 }, (_, i) => {
    const t = last - (23 - i) * HOUR;
    const h = by.get(t);
    return { hour: new Date(t).toISOString(), value: h ? value(h) : null, text: h ? text(h) : 'no report' };
  });
}

export const perSecond = (n: number) => `${bytes(n)}/s`;

/** A share in percent: one decimal below 10, so a quiet machine does not read as 0. */
export const share = (pct: number) => `${pct.toFixed(pct < 10 ? 1 : 0)}%`;

/** How long the machine has been on. */
export function onFor(s: number): string {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 48 * 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86_400)} days`;
}
