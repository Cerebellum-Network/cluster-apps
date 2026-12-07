import type { CardSummary } from './api';

/**
 * The amount handed to Stripe Checkout, stashed across the redirect so the
 * success message that shows after the return can name it. sessionStorage
 * survives the redirect in the same tab; a blocked store just means the success
 * message falls back to a plain reload.
 *
 * Shared because the Checkout is started inside the Add funds dialog
 * (BillingPayments) but the return lands on /billing with the dialog closed, so
 * the page (Billing) handles it (#190 review).
 */
const CHECKOUT_KEY = 'dc-billing:checkout-amount';

/**
 * A top-up's Checkout. It drops a plan's mark left by a Checkout abandoned
 * before: this return is the top-up's, not that plan's fee (#201 review).
 */
export function saveCheckoutAmount(amount: number): void {
  try {
    sessionStorage.removeItem(PLAN_KEY);
    sessionStorage.setItem(CHECKOUT_KEY, amount.toFixed(2));
  } catch {
    /* ignore: the success message falls back to a reload */
  }
}

/** Reads and clears the stashed amount; null when absent or storage is blocked. */
export function readCheckoutAmount(): number | null {
  try {
    const v = sessionStorage.getItem(CHECKOUT_KEY);
    sessionStorage.removeItem(CHECKOUT_KEY);
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}

// ── Plan ─────────────────────────────────────────────────────────────────────

/**
 * The plan whose first fee was handed to Stripe Checkout. The plan fee returns
 * to the same `/billing?checkout=success` as a top-up, so the page tells them
 * apart by this mark: the plan starts once Stripe reports it paid.
 */
const PLAN_KEY = 'dc-billing:checkout-plan';

/** A plan handed to Stripe: its id (to tell when the account is on it) and its name. */
export interface PlanMark {
  id: string;
  name: string;
}

/** A plan's Checkout; it drops a top-up's amount left by an abandoned one, as saveCheckoutAmount drops this. */
export function savePlanCheckout(plan: PlanMark): void {
  try {
    sessionStorage.removeItem(CHECKOUT_KEY);
    sessionStorage.setItem(PLAN_KEY, JSON.stringify({ id: plan.id, name: plan.name }));
  } catch {
    /* ignore: the return then reads as a plain payment */
  }
}

/** Reads and clears the plan mark; null when absent, unreadable or storage is blocked. */
export function readPlanCheckout(): PlanMark | null {
  try {
    const v = sessionStorage.getItem(PLAN_KEY);
    sessionStorage.removeItem(PLAN_KEY);
    if (!v) return null;
    const m = JSON.parse(v) as Partial<PlanMark>;
    return typeof m?.id === 'string' && typeof m.name === 'string' ? { id: m.id, name: m.name } : null;
  } catch {
    return null;
  }
}

/** While the page waits for a plan to start: read the account every 3 s, for up to 30 s. */
export const PLAN_POLL_MS = 3000;
export const PLAN_GIVE_UP_MS = 30_000;
/** A payment the bank wants confirmed waits on the developer in another tab: up to 10 min. */
export const PLAN_CONFIRM_GIVE_UP_MS = 10 * 60_000;

// ── Replace card ─────────────────────────────────────────────────────────────

const CARD_KEY = 'dc-billing:card-before';

/** A card as one comparable string; '' for no card. */
export const cardSignature = (c: CardSummary | null): string =>
  c ? [c.brand, c.last4, c.exp_month, c.exp_year].map((v) => v ?? '').join('|') : '';

/** Stash the card on file before leaving for Stripe, so the return can tell when the new one has landed. */
export function saveCardBefore(card: CardSummary | null): void {
  try {
    sessionStorage.setItem(CARD_KEY, cardSignature(card));
  } catch {
    /* ignore: the return then trusts any card it sees */
  }
}

/** Reads and clears the stashed card; null when absent or storage is blocked. */
export function readCardBefore(): string | null {
  try {
    const v = sessionStorage.getItem(CARD_KEY);
    sessionStorage.removeItem(CARD_KEY);
    return v;
  } catch {
    return null;
  }
}

/**
 * Back from Stripe at `?checkout=card`, the card on file changes only once the
 * PSP webhook lands, which can be after the return:
 * - `saving` until the profile shows a different card than before;
 * - `updated` once it does;
 * - `slow` when the reload poll ended with no change.
 * `now` is undefined while the profile hasn't loaded. With no stashed card
 * (`before` null: storage blocked, or another tab) any card counts as the new one.
 */
export function cardReturnStatus(
  before: string | null,
  now: CardSummary | null | undefined,
  pollDone: boolean,
): 'saving' | 'updated' | 'slow' {
  if (now) {
    const sig = cardSignature(now);
    if (before === null || sig !== before) return 'updated';
  }
  return pollDone ? 'slow' : 'saving';
}

// ── Top-up landing ───────────────────────────────────────────────────────────

/** Poll every 5s, for up to 5 minutes: the CERE deposit takes 1-3 minutes to finalize. */
export const TOPUP_POLL_MS = 5_000;
export const TOPUP_GIVE_UP_MS = 5 * 60_000;
export const TOPUP_ADDED_SHOW_MS = 8_000;

/**
 * A paid top-up waiting to reach the balance. `cents` is the amount paid (0 when
 * unknown, then any rise counts); `base` is the balance (cents) when the wait
 * began, null until first read.
 */
export interface PendingTopUp {
  cents: number;
  base: number | null;
  phase: 'adding' | 'added' | 'slow';
}

/** The next state given a balance reading: fixes the base on first read, `added` once it has risen by the amount. */
export function topUpProgress(t: PendingTopUp, balanceCents: number): PendingTopUp {
  if (t.base == null) return { ...t, base: balanceCents };
  if (t.phase === 'adding' || t.phase === 'slow') {
    if (balanceCents >= t.base + Math.max(t.cents, 1)) return { ...t, phase: 'added' };
  }
  return t;
}

const amountOf = (cents: number): string => (cents > 0 ? `$${(cents / 100).toFixed(2)}` : '');

export const topUpAdding = (cents: number): string => (cents > 0 ? `Adding ${amountOf(cents)}…` : 'Adding funds…');

export function topUpBanner(t: PendingTopUp): string {
  const a = amountOf(t.cents);
  if (t.phase === 'added') return a ? `${a} added.` : 'Funds added.';
  if (t.phase === 'slow') return `Still adding ${a || 'your funds'} — refresh in a few minutes.`;
  return a ? `${a} paid — adding to your balance…` : 'Payment received — adding to your balance…';
}
