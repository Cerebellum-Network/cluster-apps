import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dropHeldTopUp, HELD_TOPUP_MS, holdTopUp, readHeldTopUp, topUpKeys } from './topUpKey';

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
    dropHeldTopUp('aa', 'k1');
    expect(readHeldTopUp('aa', 1000)).toBeNull();
  });
  it('is dropped only under its own key', () => {
    holdTopUp('aa', 2500, 'k1', 1000);
    dropHeldTopUp('aa', 'k2');
    expect(readHeldTopUp('aa', 1000)?.key).toBe('k1');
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

describe('the page’s top-up keys', () => {
  const store = new Map<string, string>();
  let n = 0;
  const keys = () => topUpKeys(() => `k${++n}`);
  beforeEach(() => {
    store.clear();
    n = 0;
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('the same body keeps its key; another amount or the other card gets a fresh one', () => {
    const k = keys();
    expect(k.keyFor('aa', 2500, false)).toEqual({ key: 'k1', repeat: false });
    expect(k.keyFor('aa', 2500, false)).toEqual({ key: 'k1', repeat: true });
    expect(k.keyFor('aa', 3000, false)).toEqual({ key: 'k2', repeat: false });
    expect(k.keyFor('aa', 3000, true)).toEqual({ key: 'k3', repeat: false });
  });
  it('a held saved-card charge is taken up after a reload', () => {
    holdTopUp('aa', 2500, 'k0');
    expect(keys().keyFor('aa', 2500, false)).toEqual({ key: 'k0', repeat: true });
  });
  it('a payment with another card in between leaves the held one, answered or not', () => {
    const k = keys();
    const { key } = k.keyFor('aa', 2500, false);
    holdTopUp('aa', 2500, key);
    // Another card, no answer: the saved card's charge still goes out under its key.
    expect(k.keyFor('aa', 2500, true).key).toBe('k2');
    expect(k.keyFor('aa', 2500, false)).toEqual({ key: 'k1', repeat: true });
    // Another card, refused: letting go of its key leaves the held one.
    k.clear('aa', k.keyFor('aa', 2500, true).key);
    expect(readHeldTopUp('aa')?.key).toBe('k1');
    expect(k.keyFor('aa', 2500, false)).toEqual({ key: 'k1', repeat: true });
  });
  it('a definite outcome of its own request lets it go', () => {
    const k = keys();
    holdTopUp('aa', 2500, k.keyFor('aa', 2500, false).key);
    k.clear('aa', 'k1');
    expect(readHeldTopUp('aa')).toBeNull();
    expect(k.keyFor('aa', 2500, false)).toEqual({ key: 'k2', repeat: false });
  });
});
