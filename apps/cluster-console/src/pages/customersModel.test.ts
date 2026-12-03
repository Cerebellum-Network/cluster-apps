import { describe, expect, it } from 'vitest';

import type { AdminAccount } from '~/api/accounts';
import type { UsageByBucket } from '~/api/types';

import { groupCustomers, ownerKeys } from './customersModel';

const A = 'aa'.repeat(32);
const B = 'bb'.repeat(32);
const C = 'cc'.repeat(32);

const bucket = (
  id: number,
  account: string | null | undefined,
  billed: number,
  last = '2026-12-03T10:00:00Z',
): UsageByBucket => ({
  bucket: id,
  account,
  sandboxes: 1,
  last_active: last,
  records: 1,
  cpu_s: billed / 2,
  ram_gib_s: 0,
  billed_cpu_s: billed,
  billed_ram_gib_s: billed / 4,
  without_billed: 0,
});

const acct = (account: string, email: string | null, name: string | null): AdminAccount => ({
  account,
  status: 'active',
  email,
  name,
  plan: 'free',
  created_at: '2026-12-01T00:00:00Z',
});

describe('groupCustomers', () => {
  const usage = [
    bucket(1, A, 10, '2026-12-03T09:00:00Z'),
    bucket(2, B, 30),
    bucket(3, `0x${A.toUpperCase()}`, 25, '2026-12-03T11:00:00Z'),
    bucket(4, null, 5),
    bucket(5, undefined, 1),
    bucket(6, C, 2),
  ];

  it('groups an account’s buckets and sums them, largest billed first', () => {
    const rows = groupCustomers(usage, null);
    expect(rows.map((r) => r.key)).toEqual([A, B, 'bucket:4', C, 'bucket:5']);
    const a = rows[0];
    expect(a.buckets).toEqual([1, 3]);
    expect(a.billed_cpu_s).toBe(35);
    expect(a.sandboxes).toBe(2);
    expect(a.last_active).toBe('2026-12-03T11:00:00Z');
  });

  it('names a customer by email, then name, then key, then bucket', () => {
    const accounts = new Map([
      [A, acct(A, 'ann@example.test', 'Ann')],
      [B, acct(B, null, 'Bob')],
    ]);
    const rows = groupCustomers(usage, accounts);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by[A]).toMatchObject({ label: 'ann@example.test', detail: 'Ann', registered: true });
    expect(by[B]).toMatchObject({ label: 'Bob', detail: 'bbbbbb…bbbb', registered: true });
    expect(by[C]).toMatchObject({ label: 'cccccc…cccc', detail: null, registered: false });
    expect(by['bucket:4']).toMatchObject({ label: 'Bucket 4', account: null, registered: null });
  });

  it('does not call an account unregistered when the service was not asked', () => {
    expect(groupCustomers(usage, null).find((r) => r.key === C)?.registered).toBeNull();
  });
});

describe('ownerKeys', () => {
  it('is each owner once, normalised', () => {
    expect(ownerKeys([bucket(1, A, 1), bucket(2, `0x${A}`, 1), bucket(3, null, 1), bucket(4, B, 1)])).toEqual([A, B]);
  });
});
