import { describe, expect, it, vi } from 'vitest';

import { clearDelegations, createCachedDelegation, DELEGATION_MARGIN_MS, readDelegation } from './delegationCache';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
  };
};
const result = (token: string, ms: number) => ({
  token,
  expiresAt: new Date(Date.now() + ms).toISOString(),
  issuer: 'i',
});
const HOUR = 3_600_000;

describe('cached delegation', () => {
  it('mints once and a new handle (a reload) reuses it', async () => {
    const s = store();
    const mint = vi.fn(async () => result('d1', HOUR));
    const a = createCachedDelegation('acc', mint, HOUR, s);
    expect(await a.getToken()).toBe('d1');
    expect(await a.getToken()).toBe('d1');
    const b = createCachedDelegation('acc', mint, HOUR, s);
    expect(await b.getToken()).toBe('d1');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('is per account', async () => {
    const s = store();
    const mint = vi.fn(async () => result('d1', HOUR));
    await createCachedDelegation('a', mint, HOUR, s).getToken();
    await createCachedDelegation('b', mint, HOUR, s).getToken();
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('re-mints when under the margin remains', async () => {
    const s = store();
    const mint = vi.fn(async () => result('d', DELEGATION_MARGIN_MS - 1000));
    const h = createCachedDelegation('acc', mint, HOUR, s);
    await h.getToken();
    expect(readDelegation('acc', Date.now(), s)).toBeNull();
    await h.getToken();
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('refresh (a 401) drops the cache and mints once', async () => {
    const s = store();
    let n = 0;
    const mint = vi.fn(async () => result(`d${++n}`, HOUR));
    const h = createCachedDelegation('acc', mint, HOUR, s);
    expect(await h.getToken()).toBe('d1');
    expect(await h.refresh()).toBe('d2');
    expect(await h.getToken()).toBe('d2');
    expect(mint).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight mint and uses the fallback TTL for an unreadable expiry', async () => {
    const s = store();
    const mint = vi.fn(async () => ({ token: 'd', expiresAt: 'garbage', issuer: 'i' }));
    const h = createCachedDelegation('acc', mint, HOUR, s);
    await Promise.all([h.getToken(), h.getToken()]);
    expect(mint).toHaveBeenCalledTimes(1);
    const c = readDelegation('acc', Date.now(), s)!;
    expect(c.expiresAt - Date.now()).toBeGreaterThan(HOUR - 5000);
  });

  it('rejects after close, and clearDelegations empties the cache', async () => {
    const s = store();
    const h = createCachedDelegation('acc', async () => result('d', HOUR), HOUR, s);
    await h.getToken();
    clearDelegations(s);
    expect(readDelegation('acc', Date.now(), s)).toBeNull();
    h.close();
    await expect(h.getToken()).rejects.toThrow('delegation-closed');
  });
});
