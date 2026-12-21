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

/** Lets go of the one held under `key`: the outcome of another request, such as a payment with another card, leaves it. */
export function dropHeldTopUp(account: string, key: string): void {
  try {
    const h = JSON.parse(localStorage.getItem(PREFIX + account) ?? 'null') as Partial<HeldTopUp> | null;
    if (h?.key === key) localStorage.removeItem(PREFIX + account);
  } catch {
    /* ignore */
  }
}

/**
 * The page's top-up keys: held by Billing, not the dialog, so closing and
 * reopening Add funds cannot mint a new key for the same charge. A key is tied
 * to the body (the service refuses another body under a key), so another
 * amount, or a new card instead of the saved one, gets a fresh key. The held
 * saved-card charge comes first: the same amount on the saved card goes out
 * under its key again, after a reload and after a payment with another card in
 * between. A key is let go only after the outcome of its own request.
 */
export function topUpKeys(mint: () => string) {
  let last: { cents: number; newCard: boolean; key: string } | null = null;
  return {
    /** `repeat`: an earlier try under the key got no definite answer. */
    keyFor(account: string | null, cents: number, newCard: boolean): { key: string; repeat: boolean } {
      const held = !newCard && account ? readHeldTopUp(account) : null;
      if (held?.cents === cents) last = { cents, newCard: false, key: held.key };
      const repeat = last?.cents === cents && last.newCard === newCard;
      if (!last || !repeat) last = { cents, newCard, key: mint() };
      return { key: last.key, repeat };
    },
    /** After a definite outcome of the request sent under `key`. */
    clear(account: string | null, key: string): void {
      if (last?.key === key) last = null;
      if (account) dropHeldTopUp(account, key);
    },
  };
}
export type TopUpKeys = ReturnType<typeof topUpKeys>;
