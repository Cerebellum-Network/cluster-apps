// What an account has to be told on Billing, and what it may top up now: pure
// functions over payment-service's account, unit-tested.
import type { Account } from './api';
import { usd } from './format';

/**
 * The notices above the Billing cards. A suspended account's one covers its
 * held payments too. The auto top-up's states are shown where it is set.
 */
export function accountNotices(account: Pick<Account, 'status' | 'attention'> | null): string[] {
  if (!account) return [];
  if (account.status === 'suspended') {
    return [
      'This account is suspended. Top-ups, plan changes and new cards are turned off, and a payment not on your balance yet waits. Talk to the cluster team.',
    ];
  }
  const out: string[] = [];
  if (account.attention.includes('funding_held')) {
    out.push(
      'A payment is on hold: the cluster team checks it before it reaches your balance. You don’t need to pay again.',
    );
  }
  if (account.attention.includes('funding_failed')) {
    out.push(
      'A payment was taken but hasn’t reached your balance. The cluster team is looking into it. You don’t need to pay again.',
    );
  }
  return out;
}

/** What one top-up may take now, in USD. */
export interface TopUpRange {
  min: number;
  max: number;
  /** Today's limit leaves less than a top-up otherwise may take. */
  limitedToday: boolean;
  /** Today's limit leaves less than the smallest top-up. */
  usedUp: boolean;
}

export function topUpRange(limits: Account['topup_limits'] | null): TopUpRange | null {
  if (!limits) return null;
  const today = Math.min(limits.today_cents ?? limits.max_cents, limits.max_cents);
  return {
    min: limits.min_cents / 100,
    max: today / 100,
    limitedToday: today < limits.max_cents,
    usedUp: today < limits.min_cents,
  };
}

/** The line under the amount field. */
export function rangeText(range: TopUpRange | null): string {
  if (!range) return 'Reading your top-up limits…';
  if (range.usedUp) return 'You have reached today’s top-up limit. Try again tomorrow.';
  return `${usd(range.min)} to ${usd(range.max)}${range.limitedToday ? ' today' : ''}`;
}

/** Why auto top-up does not charge although it is on: today's limit is below what it adds. */
export function autoTopUpLimited(account: Pick<Account, 'attention' | 'auto_topup' | 'topup_limits'>): string | null {
  const range = topUpRange(account.topup_limits ?? null);
  if (!range || !account.auto_topup || !account.attention.includes('auto_topup_limited')) return null;
  const adds = usd(account.auto_topup.amount_cents / 100);
  return `Waiting: it adds ${adds}, and today’s limit leaves ${usd(range.max)}. It charges again once the limit allows. A lower amount can start sooner.`;
}
