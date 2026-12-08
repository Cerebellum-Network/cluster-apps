/**
 * The account's gateway bucket list as last read, per account, in localStorage.
 * Listing needs a gateway credential, and minting one signs: while the wallet
 * is keyless (after a reload) and the credential has lapsed, pages show this
 * list instead of asking for the passkey. Names and public flags only.
 */
import type { Bucket } from './types';

const PREFIX = 'dc.storage.buckets:';

export function readCachedBuckets(account: string): Bucket[] | null {
  try {
    const raw = localStorage.getItem(PREFIX + account);
    if (!raw) return null;
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return null;
    return list.filter((b): b is Bucket => typeof b?.name === 'string' && typeof (b as Bucket).isPublic === 'boolean');
  } catch {
    return null;
  }
}

export function writeCachedBuckets(account: string, buckets: Bucket[]): void {
  try {
    localStorage.setItem(PREFIX + account, JSON.stringify(buckets.map(({ name, isPublic }) => ({ name, isPublic }))));
  } catch {
    /* storage blocked: the next keyless reload shows Continue instead of the list */
  }
}
