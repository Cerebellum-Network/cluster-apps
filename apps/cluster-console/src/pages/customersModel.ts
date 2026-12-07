import type { AdminAccount } from '~/api/accounts';
import type { UsageByBucket } from '~/api/types';
import { shortKey } from '~/format';

/**
 * One customer on the Customers page: an account and its buckets, or, when
 * the bucket's owner is not known, the bucket alone.
 */
export interface CustomerRow {
  key: string;
  /** The owner's key (hex, no 0x); null when the console backend could not read it. */
  account: string | null;
  /** Email, else name, else the short key, else "Bucket N". */
  label: string;
  /** What else names it: the name under an email, the short key under a name. */
  detail: string | null;
  /** Registered with the Payment Service; false for a key it does not know, null when not asked. */
  registered: boolean | null;
  buckets: number[];
  sandboxes: number;
  cpu_s: number;
  billed_cpu_s: number;
  billed_ram_gib_s: number;
  last_active: string;
}

/**
 * The buckets grouped by owner, largest billed first. `accounts` is the
 * Payment Service's answer for the owners, or null when it was not read
 * (no delegation, not configured, or failed).
 */
export function groupCustomers(byBucket: UsageByBucket[], accounts: Map<string, AdminAccount> | null): CustomerRow[] {
  const rows = new Map<string, CustomerRow>();
  for (const b of byBucket) {
    const owner = b.account ? b.account.toLowerCase().replace(/^0x/, '') : null;
    const key = owner ?? `bucket:${b.bucket}`;
    let r = rows.get(key);
    if (!r) {
      const a = owner ? accounts?.get(owner) : undefined;
      r = {
        key,
        account: owner,
        label: a?.email || a?.name || (owner ? shortKey(owner) : `Bucket ${b.bucket}`),
        detail: a?.email ? (a.name ?? shortKey(owner)) : a?.name ? shortKey(owner) : null,
        registered: owner && accounts ? !!a : null,
        buckets: [],
        sandboxes: 0,
        cpu_s: 0,
        billed_cpu_s: 0,
        billed_ram_gib_s: 0,
        last_active: b.last_active,
      };
      rows.set(key, r);
    }
    r.buckets.push(b.bucket);
    r.sandboxes += b.sandboxes;
    r.cpu_s += b.cpu_s;
    r.billed_cpu_s += b.billed_cpu_s;
    r.billed_ram_gib_s += b.billed_ram_gib_s;
    if (Date.parse(b.last_active) > Date.parse(r.last_active)) r.last_active = b.last_active;
  }
  return [...rows.values()].sort((x, y) => y.billed_cpu_s - x.billed_cpu_s);
}

/** The distinct owner keys of the buckets, to ask the Payment Service about. */
export const ownerKeys = (byBucket: UsageByBucket[]): string[] =>
  [...new Set(byBucket.flatMap((b) => (b.account ? [b.account.toLowerCase().replace(/^0x/, '')] : [])))].sort();
