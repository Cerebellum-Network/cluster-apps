import { describe, expect, it } from 'vitest';

import { cursorsFor, readFor, retryable } from './transactionsPaging';

describe('transactions paging', () => {
  it('keeps the cursors for the same scope and starts over for another, with no old cursor', () => {
    const p = { scope: 'a|', cursors: [null, 'c2'] };
    expect(cursorsFor(p, 'a|')).toEqual([null, 'c2']);
    expect(cursorsFor(p, 'a|charge')).toEqual([null]);
    expect(cursorsFor(p, 'b|')).toEqual([null]);
  });

  it('shows a page only for the scope it was read for', () => {
    const r = { scope: 'a|', value: 1 };
    expect(readFor(r, 'a|')).toBe(1);
    expect(readFor(r, 'a|charge')).toBeNull();
    expect(readFor(null, 'a|')).toBeNull();
  });

  it('reads a deposit again unless it answered', () => {
    expect(retryable(undefined)).toBe(true);
    expect(retryable({ error: new Error('x') })).toBe(true);
    expect(retryable({ balance: null })).toBe(false);
  });
});
