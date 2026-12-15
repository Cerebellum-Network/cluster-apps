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
 * adding the card is the fix, and it is free.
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

const ADDS: ReadonlySet<string> = new Set(['topup_checkout', 'topup_card', 'topup_auto', 'credit']);

/** Paid money that has not reached the balance: its on-chain deposit is held, expired or failed. */
export function stuckDeposits(payments: Pick<Payment, 'kind' | 'status' | 'funding_status' | 'amount_cents'>[]) {
  return payments.filter(
    (p) =>
      ADDS.has(p.kind) &&
      p.status === 'succeeded' &&
      (p.funding_status === 'held' || p.funding_status === 'expired' || p.funding_status === 'failed'),
  );
}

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
  payments: Pick<Payment, 'kind' | 'status' | 'funding_status' | 'amount_cents'>[] | null;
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
