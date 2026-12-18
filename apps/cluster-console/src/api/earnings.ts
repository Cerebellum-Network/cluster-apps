import type { ConsoleApi } from './client';

/**
 * A provider's rewards from the cluster's DAC payouts (M16), as the console
 * backend keeps them from the blockchain (DdcPayouts receipts and Rewarded
 * events). Amounts are decimal strings in planck (10^-10 CERE). The chain
 * pays the provider account that registered the node, not each node.
 */

export interface EarnedDay {
  /** YYYY-MM-DD, UTC. */
  day: string;
  eras: number;
  rewarded: string;
  expected: string;
}

export interface EarnedEra {
  era: number;
  /** When the era's payout was finalized; null when the backend could not read that block's time. */
  paid_at: string | null;
  rewarded: string;
  /** What the payout meant to pay; above `rewarded` when the cluster's pool fell short. */
  expected: string;
}

export interface Earnings {
  account: string;
  days_back: number;
  /** UTC days with a reward, oldest first. */
  days: EarnedDay[];
  /** The newest eras with a reward, newest first (at most 20); `eras(before)` gives the older ones. */
  eras: EarnedEra[];
  eras_in_window: number;
  rewarded: string;
  expected: string;
  /** Paid in the 24 hours up to now, and in the 24 hours before. */
  last_24h: string;
  prev_24h: string;
  /** The cluster's newest paid era, whoever it paid: null when the cluster has paid none. */
  last_paid: { era: number; paid_at: string | null } | null;
  /** When the oldest era the backend read whole was paid: null when it has read none whole. */
  known_since: string | null;
  /** Eras of the window not read whole from the chain yet: their rewards are in no total here. */
  unread_eras: number;
  /** The backend is still reading older eras of the chain. */
  filling_in: boolean;
  /** The end of the backend's last good read of the chain's payouts: null when it has finished none. */
  last_read_at: string | null;
}

/** One page of older eras: `more` says still older ones remain in the window. */
export interface EarnedErasPage {
  eras: EarnedEra[];
  more: boolean;
}

/** A node's work, from the eras' usage documents. */
export interface NodeUsed {
  puts: number;
  gets: number;
  stored_bytes: number;
  transferred_bytes: number;
  cpu_units: number;
  ram_units: number;
  gpu_units: number;
}

export interface NodeHour {
  hour: string;
  eras: number;
  used: NodeUsed;
  earned: string;
  /** verifying while any of its eras is still to be paid; unpaid when the paid ones gave this provider nothing. */
  payout: 'paid' | 'verifying' | 'unpaid';
}

/** One node's work and its part of the account's rewards. */
export interface NodeEarning {
  node_key: string;
  used: NodeUsed;
  earned: string;
  earned_by: { storage: string; delivery: string; requests: string; compute: string };
  verifying_eras: number;
  /** Newest first. */
  hours: NodeHour[];
}

/**
 * The rewards paid in the last hours split between the nodes by what each
 * one's work was worth. `not_split` is of eras whose work per node was not recorded.
 */
export interface NodeEarnings {
  account: string;
  hours_back: number;
  nodes: NodeEarning[];
  not_split: { eras: number; rewarded: string };
}

export const earningsApi = (api: ConsoleApi) => ({
  /** `provider` is an account the wallet acts for; omitted, the wallet's own. */
  read: (days: number, provider?: string | null, signal?: AbortSignal) =>
    api.get<Earnings>('/earnings', provider ? { days, provider } : { days }, signal),
  /** The eras of the same window older than era `before`, newest first. */
  eras: (days: number, before: number, limit: number, provider?: string | null, signal?: AbortSignal) =>
    api.get<EarnedErasPage>(
      '/earnings/eras',
      provider ? { days, before, limit, provider } : { days, before, limit },
      signal,
    ),
  /** The wallet's own nodes: what each did and earned in the last hours. */
  nodes: (hours: number, signal?: AbortSignal) => api.get<NodeEarnings>('/earnings/nodes', { hours }, signal),
});
