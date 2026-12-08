/**
 * The console's COMPUTE token for a bucket (compute/useComputeToken.ts): what
 * Inference → Usage reads the inference gateway with, and what Sandboxes and
 * Agents call the compute gateway with. Cached in localStorage per (account,
 * bucket) until it expires, so the wallet is not asked again on a reload, in
 * another tab or after the browser restarts, and one token serves every page.
 *
 * The gateway's /api/v1/metrics and /api/v1/limits sit behind the same
 * COMPUTE check as inference (ddc-node pkg/shared/auth tokenmiddleware): there
 * is no read-only DDC operation, so this token could also run inference billed
 * to the bucket. It lived 24h in sessionStorage for that reason, but minting it
 * signs, and a wallet resumed after a reload signs only behind its passkey
 * prompt: the product choice is a 30-day sign-in over the shorter bearer.
 * Sign-out and an expired session clear it (wallet/session.tsx).
 */

/** How long a minted usage token lives. */
export const USAGE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A cached token this close to expiry is treated as gone, so a read never races it. */
export const USAGE_TOKEN_MARGIN_MS = 2 * 60 * 1000;

const PREFIX = 'dc.inference.usageToken';
/** Every cached token's key starts with this. */
export const USAGE_TOKEN_KEY_PREFIX = `${PREFIX}:`;

export interface CachedToken {
  token: string;
  expiresAt: number;
}

export const usageTokenKey = (account: string, bucketId: string): string => `${PREFIX}:${account}:${bucketId}`;

/** The minimal Storage surface used, so tests can pass a Map-backed fake. */
export type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** What clearing needs on top: walking the keys. */
export type ListableStorage = TokenStorage & Pick<Storage, 'length' | 'key'>;

function storage(): ListableStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The cached token for (account, bucket) with its expiry, or null when none, unreadable, or about to expire. */
export function readUsageTokenEntry(
  account: string,
  bucketId: string,
  nowMs = Date.now(),
  store = storage(),
): CachedToken | null {
  if (!store) return null;
  try {
    const raw = store.getItem(usageTokenKey(account, bucketId));
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<CachedToken>;
    if (typeof c.token !== 'string' || typeof c.expiresAt !== 'number') return null;
    if (c.expiresAt - USAGE_TOKEN_MARGIN_MS <= nowMs) {
      store.removeItem(usageTokenKey(account, bucketId));
      return null;
    }
    return { token: c.token, expiresAt: c.expiresAt };
  } catch {
    return null;
  }
}

/** The cached token for (account, bucket), or null when none, unreadable, or about to expire. */
export function readUsageToken(
  account: string,
  bucketId: string,
  nowMs = Date.now(),
  store = storage(),
): string | null {
  return readUsageTokenEntry(account, bucketId, nowMs, store)?.token ?? null;
}

export function writeUsageToken(
  account: string,
  bucketId: string,
  token: string,
  expiresAt: number,
  store = storage(),
): void {
  try {
    store?.setItem(usageTokenKey(account, bucketId), JSON.stringify({ token, expiresAt } satisfies CachedToken));
  } catch {
    /* storage full or blocked: the token stays in memory for this visit */
  }
}

export function dropUsageToken(account: string, bucketId: string, store = storage()): void {
  try {
    store?.removeItem(usageTokenKey(account, bucketId));
  } catch {
    /* nothing to drop */
  }
}

/**
 * Drop every cached usage token, for every account and bucket. Each is a
 * COMPUTE bearer for its bucket, good for 30 days, so none may outlive the
 * session: called on sign-out and when the session expires.
 */
export function clearUsageTokens(store: ListableStorage | null = storage()): void {
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k?.startsWith(USAGE_TOKEN_KEY_PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    /* storage blocked: nothing was cached */
  }
}
