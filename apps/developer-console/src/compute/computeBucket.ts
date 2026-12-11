/**
 * Which of the wallet's buckets the Sandboxes and Agents pages act in: the one the developer picked, remembered per
 * account in this browser, while the wallet still owns it; otherwise the first.
 */
const KEY = 'console.computeBucket.';

/** The bucket this browser remembers for `account`, or null. */
export function rememberedBucket(account: string | null): string | null {
  if (!account) return null;
  try {
    return window.localStorage.getItem(KEY + account);
  } catch {
    return null;
  }
}

/** Remember `bucketId` for `account` in this browser. */
export function rememberBucket(account: string | null, bucketId: string): void {
  if (!account) return;
  try {
    window.localStorage.setItem(KEY + account, bucketId);
  } catch {
    /* storage blocked: the pick holds until the page is reloaded */
  }
}

/** The bucket to act in: `picked` when it is one of `ids`, else the first of `ids`; null when there is none. */
export function chooseBucket(ids: readonly string[], picked: string | null): string | null {
  if (picked && ids.includes(picked)) return picked;
  return ids[0] ?? null;
}
