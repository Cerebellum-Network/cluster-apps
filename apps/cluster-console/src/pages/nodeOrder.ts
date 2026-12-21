/**
 * The one order of nodes in a table, shared by Inference (the cluster's
 * nodes) and My nodes (a provider's hosts): by status group, then by requests
 * in flight, most first, then newest first.
 */
export const GROUP = { serving: 0, loading: 1, booting: 2, stopped: 3, down: 4 } as const;
export type Group = (typeof GROUP)[keyof typeof GROUP];

/** What a table's rows are ordered by. */
export interface Orderable {
  group: Group;
  /** Requests being served now, summed over the node's models; 0 when none or not known. */
  inFlight: number;
  /** When the host was created or the node first seen (RFC 3339); null when not known: such a row sorts after the dated ones. */
  since: string | null;
  /** Last tie-breaks, so the order never flickers between reads. */
  name: string;
  key: string;
}

const time = (iso: string | null) => {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** Serving before loading before booting before stopped before down; then in flight, most first; then newest first; then name and key. */
export function compareNodes(a: Orderable, b: Orderable): number {
  if (a.group !== b.group) return a.group - b.group;
  if (a.inFlight !== b.inFlight) return b.inFlight - a.inFlight;
  const ta = time(a.since);
  const tb = time(b.since);
  if (ta !== tb) return ta === null ? 1 : tb === null ? -1 : tb - ta;
  return a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
}
