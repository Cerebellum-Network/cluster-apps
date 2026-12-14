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
}

/** One page of older eras: `more` says still older ones remain in the window. */
export interface EarnedErasPage {
  eras: EarnedEra[];
  more: boolean;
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
});
