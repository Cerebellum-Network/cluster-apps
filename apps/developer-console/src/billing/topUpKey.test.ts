import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dropHeldTopUp, HELD_TOPUP_MS, holdTopUp, readHeldTopUp } from './topUpKey';

describe('a top-up without an answer', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is kept per account until dropped', () => {
    holdTopUp('aa', 2500, 'k1', 1000);
    expect(readHeldTopUp('aa', 1000)).toEqual({ cents: 2500, key: 'k1', at: 1000 });
    expect(readHeldTopUp('bb', 1000)).toBeNull();
    dropHeldTopUp('aa');
    expect(readHeldTopUp('aa', 1000)).toBeNull();
  });
  it('ends a day after its first try, retries included', () => {
    holdTopUp('aa', 2500, 'k1', 0);
    holdTopUp('aa', 2500, 'k1', HELD_TOPUP_MS);
    expect(readHeldTopUp('aa', HELD_TOPUP_MS)?.at).toBe(0);
    expect(readHeldTopUp('aa', HELD_TOPUP_MS + 1)).toBeNull();
  });
  it('gives way to a newer one', () => {
    holdTopUp('aa', 2500, 'k1', 0);
    holdTopUp('aa', 5000, 'k2', 5);
    expect(readHeldTopUp('aa', 5)).toEqual({ cents: 5000, key: 'k2', at: 5 });
  });
  it('a broken or blocked store reads as none', () => {
    store.set('dc-billing:topup:aa', '{"key":"k"}');
    expect(readHeldTopUp('aa')).toBeNull();
    store.set('dc-billing:topup:aa', 'x');
    expect(readHeldTopUp('aa')).toBeNull();
    vi.stubGlobal('localStorage', undefined);
    expect(() => holdTopUp('aa', 1, 'k')).not.toThrow();
    expect(readHeldTopUp('aa')).toBeNull();
  });
});
