/**
 * A saved-card top-up that has no answer yet: its Idempotency-Key, kept in
 * localStorage per account. After a reload, or in another tab, the same amount
 * goes out under the same key, so a charge whose answer was lost is not made
 * twice. Saved before the request is sent, dropped once the outcome is known.
 * A Checkout one is not kept: nothing is charged before Stripe's page.
 * With storage blocked only the page's own copy is left, which a reload loses.
 */
export interface HeldTopUp {
  cents: number;
  key: string;
  /** When it was first sent, ms. */
  at: number;
}

const PREFIX = 'dc-billing:topup:';
/** By then the payment is in Transactions, or was never made. */
export const HELD_TOPUP_MS = 24 * 60 * 60 * 1000;

export function readHeldTopUp(account: string, now = Date.now()): HeldTopUp | null {
  try {
    const h = JSON.parse(localStorage.getItem(PREFIX + account) ?? 'null') as Partial<HeldTopUp> | null;
    if (typeof h?.key !== 'string' || typeof h.cents !== 'number' || typeof h.at !== 'number') return null;
    return now - h.at > HELD_TOPUP_MS ? null : { cents: h.cents, key: h.key, at: h.at };
  } catch {
    return null;
  }
}

/** Keeps the key; a repeat under the same one keeps the time it was first sent. */
export function holdTopUp(account: string, cents: number, key: string, now = Date.now()): void {
  if (readHeldTopUp(account, now)?.key === key) return;
  try {
    localStorage.setItem(PREFIX + account, JSON.stringify({ cents, key, at: now }));
  } catch {
    /* ignore: the page still holds it */
  }
}

export function dropHeldTopUp(account: string): void {
  try {
    localStorage.removeItem(PREFIX + account);
  } catch {
    /* ignore */
  }
}
