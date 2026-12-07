import { describe, expect, it } from 'vitest';

import { listAccounts, MAX_KEYS, readAccounts } from './accounts';
import { PaymentApi, PaymentError } from './payment';

const key = (i: number) => i.toString(16).padStart(64, '0');

describe('readAccounts', () => {
  it('asks in pages of 100 keys with the delegation token, and keys the answer by lower-case hex', async () => {
    const calls: { url: URL; auth: string | null }[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, auth: new Headers(init?.headers).get('Authorization') });
      const accounts = url.searchParams
        .getAll('account')
        .filter((k) => k.endsWith('1'))
        .map((k) => ({ account: k.toUpperCase(), status: 'active', email: `${k.slice(-2)}@x.test`, name: null }));
      return new Response(JSON.stringify({ accounts, next_cursor: null }), { status: 200 });
    }) as typeof fetch;
    const keys = Array.from({ length: MAX_KEYS + 5 }, (_, i) => key(i));
    const got = await readAccounts(new PaymentApi('https://ps.test', 'tok', fetchImpl), [...keys, `0x${key(1)}`]);

    expect(calls).toHaveLength(2);
    expect(calls[0].url.pathname).toBe('/v1/admin/accounts');
    expect(calls[0].url.searchParams.getAll('account')).toHaveLength(MAX_KEYS);
    expect(calls[1].url.searchParams.getAll('account')).toHaveLength(5);
    expect(calls[0].auth).toBe('Bearer tok');
    expect(got.get(key(1))?.email).toBe('01@x.test');
    expect(got.has(key(2))).toBe(false);
  });

  it('throws the service’s error code', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { code: 'forbidden', message: 'not the manager' } }), {
        status: 403,
      })) as typeof fetch;
    const err = await readAccounts(new PaymentApi('https://ps.test', 'tok', fetchImpl), [key(1)]).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PaymentError);
    expect(err).toMatchObject({ status: 403, code: 'forbidden', message: 'not the manager' });
  });
});

describe('listAccounts', () => {
  it('asks for a page with no key filter, then from the cursor', async () => {
    const urls: URL[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      urls.push(url);
      const next = url.searchParams.get('cursor') ? null : 'c2';
      return new Response(JSON.stringify({ accounts: [{ account: key(1) }], next_cursor: next }), { status: 200 });
    }) as typeof fetch;
    const p1 = await listAccounts(new PaymentApi('https://ps.test', 'tok', fetchImpl), null, 50);
    expect(p1.next_cursor).toBe('c2');
    const p2 = await listAccounts(new PaymentApi('https://ps.test', 'tok', fetchImpl), p1.next_cursor, 50);
    expect(p2.next_cursor).toBeNull();
    expect(urls[0].searchParams.getAll('account')).toEqual([]);
    expect(urls[0].searchParams.get('limit')).toBe('50');
    expect(urls[0].searchParams.has('cursor')).toBe(false);
    expect(urls[1].searchParams.get('cursor')).toBe('c2');
  });
});
