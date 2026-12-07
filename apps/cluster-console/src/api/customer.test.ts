import { describe, expect, it } from 'vitest';

import { PaymentError } from './accounts';
import {
  assignPlan,
  clearLimits,
  explain,
  isUnauthorized,
  listPlans,
  listTransactions,
  putLimits,
  readCustomer,
} from './customer';

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fake(status: number, body: unknown) {
  const seen: Seen[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { seen, c: { baseUrl: 'https://pay.test', token: 'tok', fetchImpl } };
}

const KEY = 'AB'.repeat(32);

describe('the Payment Service for one customer', () => {
  it('reads the account by its key, as the manager', async () => {
    const f = fake(200, { account: KEY.toLowerCase(), email: null, plan: 'free' });
    const a = await readCustomer(f.c, `0x${KEY}`);
    expect(a?.plan).toBe('free');
    expect(f.seen[0].url).toBe(`https://pay.test/v1/admin/accounts/${KEY.toLowerCase()}`);
    expect(f.seen[0].headers.Authorization).toBe('Bearer tok');
  });

  it('calls an account it does not know not registered, and throws anything else', async () => {
    expect(await readCustomer(fake(404, { error: { code: 'not_registered', message: 'no' } }).c, KEY)).toBeNull();
    await expect(readCustomer(fake(403, { error: { code: 'not_allowed', message: 'no' } }).c, KEY)).rejects.toEqual(
      new PaymentError(403, 'not_allowed', 'no'),
    );
  });

  it('throws a 404 that is not `not_registered`: a wrong URL is not an unregistered customer', async () => {
    await expect(readCustomer(fake(404, { error: { code: 'not_found', message: 'no route' } }).c, KEY)).rejects.toEqual(
      new PaymentError(404, 'not_found', 'no route'),
    );
    await expect(readCustomer(fake(404, null).c, KEY)).rejects.toMatchObject({ status: 404, code: 'http_404' });
  });

  it('explains a 401 and a 403', () => {
    expect(isUnauthorized(new PaymentError(401, 'unauthorized', 'x'))).toBe(true);
    expect(isUnauthorized(new PaymentError(403, 'not_allowed', 'x'))).toBe(false);
    expect(explain(new PaymentError(403, 'not_allowed', 'x')).message).toBe(
      'This wallet is not the cluster’s manager on the blockchain.',
    );
    expect(explain(new PaymentError(500, 'boom', 'down')).message).toBe('down');
  });

  it('sets and clears the account’s own limits with an idempotency key', async () => {
    const f = fake(200, { account: KEY, plan: 'pro', plan_limits: {}, override: null, limits: {} });
    await putLimits(f.c, KEY, { storage_gb: 1000 }, 'k1');
    await clearLimits(f.c, KEY, 'k2');
    expect(f.seen.map((s) => [s.method, s.url.split('/').pop(), s.headers['Idempotency-Key']])).toEqual([
      ['PUT', 'limits', 'k1'],
      ['DELETE', 'limits', 'k2'],
    ]);
    expect(f.seen[0].body).toEqual({ limits: { storage_gb: 1000 } });
    expect(f.seen[1].body).toBeUndefined();
  });

  it('lists transactions by type and cursor', async () => {
    const f = fake(200, { transactions: [{ type: 'charge' }], next_cursor: 'c2' });
    const p = await listTransactions(f.c, KEY, { type: 'charge', cursor: 'c1' });
    expect(p.next_cursor).toBe('c2');
    expect(f.seen[0].url).toBe(
      `https://pay.test/v1/admin/accounts/${KEY.toLowerCase()}/transactions?type=charge&cursor=c1`,
    );
  });

  it('lists the plans, and puts the account on one with an idempotency key', async () => {
    const f = fake(200, { plans: [{ id: 'pro', name: 'Pro' }] });
    expect((await listPlans(f.c)).map((p) => p.id)).toEqual(['pro']);
    expect(await listPlans(fake(200, { plans: null }).c)).toEqual([]);
    await assignPlan(f.c, `0x${KEY}`, 'custom-acme', 'k3');
    expect(f.seen[0].url).toBe('https://pay.test/v1/admin/plans');
    expect([f.seen[1].method, f.seen[1].url, f.seen[1].headers['Idempotency-Key'], f.seen[1].body]).toEqual([
      'PUT',
      `https://pay.test/v1/admin/accounts/${KEY.toLowerCase()}/plan`,
      'k3',
      { plan: 'custom-acme' },
    ]);
  });
});
