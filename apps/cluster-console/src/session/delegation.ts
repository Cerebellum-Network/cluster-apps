/**
 * The wallet's delegation token for the Payment Service, minted once at
 * sign-in: signed-in pages never load the wallet, so it is not re-minted, and
 * the accounts' emails go away when it expires (Customers says so). Like the
 * backend session, it lives in sessionStorage: this tab only, never in a URL.
 */
const KEY = 'cluster-console.delegation';

export interface Delegation {
  token: string;
  /** The account the wallet delegated for: a token for another account is not used. */
  account: string;
  expiresAt: string;
}

export function loadDelegation(account: string | null | undefined, now: number = Date.now()): Delegation | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Delegation;
    if (!d.token || d.account !== account || !(Date.parse(d.expiresAt) > now)) return null;
    return d;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Calls `l` when a delegation is saved or cleared (the token arrives after sign-in; a 401 drops it). */
export function subscribeDelegation(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The stored delegation as it is now; a new value when it changes. */
export function delegationSnapshot(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveDelegation(d: Delegation) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // Storage blocked: the emails last until reload.
  }
  changed();
}

export function clearDelegation() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
  changed();
}
