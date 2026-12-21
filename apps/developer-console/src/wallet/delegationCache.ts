/**
 * The billing wallet delegation (a bearer for payment-service), cached in
 * sessionStorage per account with its expiry: a reload of the tab reuses it
 * instead of opening the wallet again, and it dies with the tab. Reused while
 * more than DELEGATION_MARGIN_MS remain; `refresh` (called once on a 401/403)
 * drops it and mints a new one. Concurrent mints share one wallet prompt.
 */
import type { DelegationHandle, DelegationResult } from '@cef-ai/wallet';

export const DELEGATION_MARGIN_MS = 2 * 60 * 1000;
const PREFIX = 'dc.billing.delegation:';

export type DelegationStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> &
  Partial<Pick<Storage, 'length' | 'key'>>;

function defaultStorage(): DelegationStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

interface Cached {
  token: string;
  expiresAt: number;
}

const keyOf = (account: string) => `${PREFIX}${account}`;

export function readDelegation(account: string, now = Date.now(), store = defaultStorage()): Cached | null {
  if (!store) return null;
  try {
    const raw = store.getItem(keyOf(account));
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<Cached>;
    if (typeof c.token !== 'string' || typeof c.expiresAt !== 'number') return null;
    if (c.expiresAt - DELEGATION_MARGIN_MS <= now) {
      store.removeItem(keyOf(account));
      return null;
    }
    return { token: c.token, expiresAt: c.expiresAt };
  } catch {
    return null;
  }
}

export function dropDelegation(account: string, store = defaultStorage()): void {
  try {
    store?.removeItem(keyOf(account));
  } catch {
    /* nothing to drop */
  }
}

/** Every cached delegation, for sign-out and session expiry. */
export function clearDelegations(store: DelegationStorage | null = defaultStorage()): void {
  if (!store || store.length === undefined || !store.key) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    /* storage blocked */
  }
}

/** The expiry the wallet reported, or `now + fallbackTtlMs` when it is missing or unreadable. */
export function expiryOf(result: DelegationResult, fallbackTtlMs: number, now = Date.now()): number {
  const t = Date.parse(result.expiresAt);
  return Number.isFinite(t) ? t : now + fallbackTtlMs;
}

export function createCachedDelegation(
  account: string,
  mint: () => Promise<DelegationResult>,
  fallbackTtlMs: number,
  store = defaultStorage(),
): DelegationHandle {
  let closed = false;
  let inFlight: Promise<string> | null = null;
  const fresh = (): Promise<string> => {
    if (!inFlight) {
      inFlight = mint()
        .then((r) => {
          try {
            store?.setItem(keyOf(account), JSON.stringify({ token: r.token, expiresAt: expiryOf(r, fallbackTtlMs) }));
          } catch {
            /* kept in memory for this visit only */
          }
          return r.token;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };
  const guard = () => (closed ? Promise.reject(new Error('delegation-closed')) : null);
  return {
    getToken: () =>
      guard() ?? Promise.resolve(readDelegation(account, Date.now(), store)?.token ?? null).then((t) => t ?? fresh()),
    refresh: () => {
      const g = guard();
      if (g) return g;
      dropDelegation(account, store);
      return fresh();
    },
    close: () => {
      closed = true;
    },
  };
}
