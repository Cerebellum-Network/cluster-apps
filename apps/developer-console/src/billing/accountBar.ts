/**
 * The one bar across the top of every page: the most urgent thing about the
 * account's money, or nothing. Pure, unit-tested.
 *
 * - red: the balance is $0, so new model requests and sandboxes are refused;
 * - amber: a paid top-up that hasn't reached the balance (held, delayed), or a
 *   balance that runs out within LOW_DAYS at this month's pace;
 * - green: the card trial (`cardCreditStrip`), while there is no card.
 *
 * With no card and a card trial on offer, an empty balance shows the green bar:
 * adding the card is the fix, and it is free. While a credit or top-up is on
 * its way to the balance (`pendingDeposits`), an empty balance is not red.
 */
import type { Payment } from './api';
import { usd } from './format';

export type BarTone = 'red' | 'amber' | 'green';
export interface AccountBar {
  tone: BarTone;
  message: string;
  action: { label: string; to: string };
}

/** The bar's Add a card: the bar starts Stripe's card page itself; the link is Billing's fallback. */
export const ADD_CARD_TO = '/billing?card=1';

/** Days of balance left at which the bar warns. */
export const LOW_DAYS = 3;

type PaymentLike = Pick<Payment, 'kind' | 'status' | 'funding_status' | 'amount_cents'>;

const ADDS: ReadonlySet<string> = new Set(['topup_checkout', 'topup_card', 'topup_auto', 'credit']);

/** Paid money that has not reached the balance: its on-chain deposit is held, expired or failed. */
export function stuckDeposits(payments: PaymentLike[]) {
  return payments.filter(
    (p) =>
      ADDS.has(p.kind) &&
      p.status === 'succeeded' &&
      (p.funding_status === 'held' || p.funding_status === 'expired' || p.funding_status === 'failed'),
  );
}

/** Paid money (or a granted credit) whose on-chain deposit is under way: it reaches the balance in seconds. */
export function pendingDeposits<P extends PaymentLike>(payments: P[] | null | undefined): P[] {
  return (payments ?? []).filter(
    (p) =>
      ADDS.has(p.kind) &&
      p.status === 'succeeded' &&
      (p.funding_status === 'queued' ||
        p.funding_status === 'signed' ||
        p.funding_status === 'submitted' ||
        p.funding_status === 'in_block'),
  );
}

/** What is on its way to the balance, in cents. */
export const pendingCents = (payments: PaymentLike[] | null | undefined): number =>
  pendingDeposits(payments).reduce((n, p) => n + p.amount_cents, 0);

/** The one line the credits popover and Billing's Balance card show while money is on its way. */
export const onItsWay = (cents: number): string => `${usd(cents / 100)} on its way to your balance`;

/** How often balance and payments are read while a deposit is under way, and for how long at most. */
export const FUNDING_POLL_MS = 5_000;
export const FUNDING_GIVE_UP_MS = 2 * 60_000;

/**
 * Read balance and payments again now? While a deposit is under way, for at
 * most FUNDING_GIVE_UP_MS from `since` (when these deposits were first seen).
 */
export const shouldPollFunding = (payments: PaymentLike[] | null | undefined, since: number, now: number): boolean =>
  pendingDeposits(payments).length > 0 && now - since < FUNDING_GIVE_UP_MS;

const days = (n: number) => {
  const d = Math.max(1, Math.round(n));
  return `about ${d} day${d === 1 ? '' : 's'}`;
};

export function accountBar(input: {
  /** USD; null while unknown. */
  balance: number | null;
  /** The open month's estimate; null or negative when there is none. */
  runwayDays: number | null;
  /** The card-trial line, or null (a card on file, or no card trial). */
  cardStrip: string | null;
  payments: PaymentLike[] | null;
}): AccountBar | null {
  const billing = { label: 'Add funds', to: '/billing?add=1' };
  const card = input.cardStrip ? { label: 'Add a card', to: ADD_CARD_TO } : null;

  const stuck = stuckDeposits(input.payments ?? []);
  if (stuck.length) {
    const sum = stuck.reduce((n, p) => n + p.amount_cents, 0) / 100;
    return {
      tone: 'amber',
      message: `${usd(sum)} you paid hasn’t reached your balance yet. We’re on it; nothing more is charged.`,
      action: { label: 'See billing', to: '/billing' },
    };
  }
  if (input.balance != null && input.balance <= 0) {
    if (card) return { tone: 'green', message: input.cardStrip!, action: card };
    // A credit or top-up is landing: not refused for long, so no red bar meanwhile.
    if (pendingCents(input.payments) > 0) return null;
    return {
      tone: 'red',
      message: 'Your balance is $0. New model requests and sandboxes are refused until you add funds.',
      action: billing,
    };
  }
  if (input.balance != null && input.runwayDays != null && input.runwayDays >= 0 && input.runwayDays < LOW_DAYS)
    return {
      tone: 'amber',
      message: `Balance ${usd(input.balance)}, ${days(input.runwayDays)} left at this month’s pace.`,
      action: card ?? billing,
    };
  if (card) return { tone: 'green', message: input.cardStrip!, action: card };
  return null;
}
