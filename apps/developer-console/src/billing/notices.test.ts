import { describe, expect, it } from 'vitest';

import { accountNotices, autoTopUpLimited, rangeText, topUpRange } from './notices';

describe('accountNotices', () => {
  const of = (status: 'active' | 'suspended', ...attention: string[]) => accountNotices({ status, attention });
  it('names a held and a failed payment, and nothing else', () => {
    expect(of('active', 'auto_topup_off', 'auto_topup_paused')).toEqual([]);
    expect(of('active', 'funding_held')[0]).toMatch(/on hold/);
    expect(of('active', 'funding_failed')[0]).toMatch(/hasn’t reached your balance/);
    expect(of('active', 'funding_held', 'funding_failed')).toHaveLength(2);
  });
  it('a suspended account has one notice, its held payments included', () => {
    const all = of('suspended', 'funding_held');
    expect(all).toHaveLength(1);
    expect(all[0]).toMatch(/suspended/);
  });
  it('is nothing before the account is read', () => expect(accountNotices(null)).toEqual([]));
});

describe('topUpRange', () => {
  const limits = { min_cents: 500, max_cents: 100_000 };
  it('is the limits, or what today leaves', () => {
    expect(topUpRange(limits)).toEqual({ min: 5, max: 1000, limitedToday: false, usedUp: false });
    expect(topUpRange({ ...limits, today_cents: 10_000 })).toEqual({
      min: 5,
      max: 100,
      limitedToday: true,
      usedUp: false,
    });
    expect(topUpRange({ ...limits, today_cents: 499 })?.usedUp).toBe(true);
    expect(topUpRange({ ...limits, today_cents: 500 })?.usedUp).toBe(false);
    expect(topUpRange(null)).toBeNull();
  });
  it('reads as a line', () => {
    expect(rangeText(null)).toMatch(/Reading/);
    expect(rangeText(topUpRange(limits))).toBe('$5.00 to $1,000.00');
    expect(rangeText(topUpRange({ ...limits, today_cents: 10_000 }))).toBe('$5.00 to $100.00 today');
    expect(rangeText(topUpRange({ ...limits, today_cents: 0 }))).toMatch(/reached today’s/);
  });
});

describe('autoTopUpLimited', () => {
  const account = {
    attention: ['auto_topup_limited'],
    auto_topup: { threshold_cents: 1000, amount_cents: 20_000, paused: null },
    topup_limits: { min_cents: 500, max_cents: 100_000, today_cents: 10_000 },
  };
  it('says what it adds and what today leaves, only when the service reports it', () => {
    expect(autoTopUpLimited(account)).toMatch(/adds \$200\.00, and today’s limit leaves \$100\.00/);
    expect(autoTopUpLimited({ ...account, attention: [] })).toBeNull();
    expect(autoTopUpLimited({ ...account, auto_topup: null })).toBeNull();
  });
});
