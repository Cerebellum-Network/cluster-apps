import { describe, expect, it } from 'vitest';

import type { AdminPlan } from '~/api/plans';

import {
  emptyTerms,
  formFromTerms,
  givesLess,
  idFromName,
  limitLines,
  nextPeriod,
  planStatus,
  publishImpact,
  changeKind,
  seats,
  termsDiff,
  termsFromForm,
  unpinImpact,
} from './plansModel';

const pro: AdminPlan = {
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  period: 'month',
  included_cents: 1000,
  limits: {
    inference: { models: { 'llama-*': { maxInFlight: 4 }, '*': { maxInFlight: 20 } } },
    storage_gb: 500,
    delivery_gb_month: 500,
  },
  public: true,
  version: 2,
  for_sale: 50,
  retired_at: null,
  contact: null,
  accounts: 12,
  pinned: 3,
  default: false,
  default_accounts: 0,
};
/** The default plan: 2 chose it, 40 are on it without choosing. */
const free: AdminPlan = {
  ...pro,
  id: 'free',
  name: 'Free',
  fee_cents: 0,
  included_cents: 0,
  version: 1,
  for_sale: 42,
  accounts: 2,
  pinned: 0,
  default: true,
  default_accounts: 40,
};
const dec10 = new Date(Date.UTC(2026, 11, 10, 9));

describe('limitLines', () => {
  it('lists the catch-all model first, then the rest, then storage and delivery', () => {
    expect(limitLines(pro.limits)).toEqual([
      '20 requests at once per model',
      'llama-*: 4 at once',
      '500 GB storage',
      '500 GB delivery a month',
    ]);
    expect(limitLines({})).toEqual([]);
  });
});

describe('seats and status', () => {
  it('counts against the cap; no cap says so', () => {
    expect(seats(pro)).toEqual({ text: '12 of 50', soldOut: false });
    expect(seats({ accounts: 50, default_accounts: 0, for_sale: 50 }).soldOut).toBe(true);
    expect(seats({ accounts: 7, default_accounts: 0, for_sale: null })).toEqual({ text: '7 · no cap', soldOut: false });
  });
  it('the default plan counts the accounts on it without choosing it, as sign-up does', () => {
    expect(seats(free)).toEqual({ text: '42 of 42', soldOut: true });
    expect(planStatus(free).why).toMatch(/new sign-ups are refused/);
  });
  it('retired wins, then private, then sold out', () => {
    expect(planStatus(pro).label).toBe('On sale');
    expect(planStatus({ ...pro, accounts: 50 }).label).toBe('Sold out');
    expect(planStatus({ ...pro, public: false, accounts: 50 }).label).toBe('Agreed one to one');
    expect(planStatus({ ...pro, public: false, retired_at: '2026-11-01T00:00:00Z' }).label).toBe('Retired');
  });
});

describe('nextPeriod', () => {
  it('is the 1st of next month, UTC, across the year', () => {
    expect(nextPeriod(dec10)).toEqual(new Date(Date.UTC(2027, 0, 1)));
    expect(nextPeriod(new Date(Date.UTC(2026, 10, 30, 23, 59)))).toEqual(new Date(Date.UTC(2026, 11, 1)));
  });
});

describe('publishImpact', () => {
  // What a version changes: what is paid, what may be used, or both.
  const fee = { ...pro, fee_cents: 6000 };
  const limits = { ...pro, limits: { ...pro.limits, storage_gb: 800 } };
  const both = { ...fee, limits: limits.limits };
  it('to all, the fee alone: the following accounts keep their version until the 1st, then move; pinned ones stay', () => {
    expect(publishImpact(pro, 'all', dec10, fee)).toEqual([
      '9 accounts on Pro keep version 2 until their next fee on Jan 1, then move to version 3: its fee and included use.',
      'Accounts that take Pro from now get version 3 at once.',
      '3 accounts pinned to an older version stay on it.',
    ]);
  });
  it('to all, the limits alone: the following accounts have them at once', () => {
    expect(publishImpact(pro, 'all', dec10, limits)[0]).toBe(
      '9 accounts on Pro move to version 3 at once: only the limits change, so nothing waits for the fee.',
    );
  });
  it('to all, both: the limits at once (an interim version), the fee on the 1st', () => {
    expect(publishImpact(pro, 'all', dec10, both)).toEqual([
      '9 accounts on Pro get the new limits at once (version 3, at the fee they pay now) and the new fee and included use at their next fee on Jan 1 (version 4).',
      'Accounts that take Pro from now get version 4 at once.',
      '3 accounts pinned to an older version stay on it.',
    ]);
  });
  it('to new accounts: everyone on it now keeps their version, and no interim version', () => {
    expect(publishImpact(pro, 'new_accounts', dec10, both)).toEqual([
      'The 12 accounts on Pro now keep the version they have: they are pinned to it.',
      'Accounts that take Pro from now get version 3.',
    ]);
  });
  it('a plan nobody follows says so', () => {
    expect(publishImpact({ ...pro, accounts: 0, pinned: 0 }, 'all', dec10, fee)).toEqual([
      "No account follows Pro's current version.",
      'Accounts that take Pro from now get version 3 at once.',
    ]);
    expect(publishImpact({ ...pro, accounts: 1, pinned: 0 }, 'all', dec10, fee)[0]).toMatch(/^1 account on Pro/);
  });
  it('the default plan reaches the accounts on it by default, and new sign-ups', () => {
    const freeFee = { ...free, included_cents: free.included_cents + 100 };
    expect(publishImpact(free, 'all', dec10, freeFee)).toEqual([
      '42 accounts on Free keep version 1 until their next fee on Jan 1, then move to version 2: its fee and included use.',
      'New accounts, and accounts that take Free, from now get version 2 at once.',
    ]);
    expect(publishImpact(free, 'new_accounts', dec10, freeFee)).toEqual([
      'The 42 accounts on Free now keep the version they have: they are pinned to it.',
      'New accounts, and accounts that take Free, from now get version 2.',
    ]);
  });
});

describe('changeKind', () => {
  it('tells what is paid from what may be used', () => {
    expect(changeKind(pro, { ...pro, included_cents: 0 })).toEqual({ fee: true, limits: false });
    expect(changeKind(pro, { ...pro, limits: { ...pro.limits, delivery_gb_month: 1 } })).toEqual({
      fee: false,
      limits: true,
    });
    expect(changeKind(pro, pro)).toEqual({ fee: false, limits: false });
  });
});

describe('one account', () => {
  it('agrees with its verb', () => {
    const one = { ...pro, accounts: 2, pinned: 1 };
    const fee = { ...one, fee_cents: 6000 };
    expect(publishImpact(one, 'all', dec10, fee)[0]).toBe(
      '1 account on Pro keeps version 2 until its next fee on Jan 1, then moves to version 3: its fee and included use.',
    );
    expect(publishImpact(one, 'all', dec10, { ...fee, limits: { storage_gb: 1 } })[0]).toBe(
      '1 account on Pro gets the new limits at once (version 3, at the fee it pays now) and the new fee and included use at its next fee on Jan 1 (version 4).',
    );
    expect(publishImpact(one, 'all', dec10, fee)[2]).toBe('1 account pinned to an older version stays on it.');
    expect(unpinImpact(one, dec10)).toBe(
      '1 account pinned to an older version of Pro moves to version 2 on Jan 1, at its next fee.',
    );
    expect(publishImpact({ ...one, accounts: 1, pinned: 0 }, 'new_accounts', dec10, one)[0]).toBe(
      'The 1 account on Pro now keeps the version it has: it is pinned to it.',
    );
  });
});

describe('unpinImpact', () => {
  it('names how many move and when', () => {
    expect(unpinImpact(pro, dec10)).toBe(
      '3 accounts pinned to an older version of Pro move to version 2 on Jan 1, at their next fee.',
    );
  });
});

describe('termsDiff', () => {
  it('lists only what changes', () => {
    const next = {
      ...pro,
      fee_cents: 5900,
      limits: { ...pro.limits, inference: { models: { '*': { maxInFlight: 25 } } }, delivery_gb_month: undefined },
    };
    expect(termsDiff(pro, next)).toEqual([
      { what: 'Monthly fee', from: '$50.00 a month', to: '$59.00 a month' },
      { what: 'Requests per model', from: '20 at once', to: '25 at once' },
      { what: 'Requests, llama-*', from: '4 at once', to: 'no limit' },
      { what: 'Delivery a month', from: '500 GB', to: 'no limit' },
    ]);
    expect(termsDiff(pro, pro)).toEqual([]);
  });
});

describe('the terms form', () => {
  it('round-trips a plan', () => {
    const f = formFromTerms(pro);
    expect(f).toEqual({
      fee: '50',
      included: '10',
      atOnce: '',
      models: [
        { pattern: '*', max: '20' },
        { pattern: 'llama-*', max: '4' },
      ],
      storage: '500',
      delivery: '500',
    });
    const back = termsFromForm(f);
    expect('terms' in back && back.terms).toEqual({
      fee_cents: 5000,
      period: 'month',
      included_cents: 1000,
      limits: pro.limits,
    });
  });
  it('reads cents and blanks; an empty model row is dropped', () => {
    const r = termsFromForm({ ...emptyTerms, fee: '$49.99', included: '0.5', models: [{ pattern: '', max: '' }] });
    expect(r).toEqual({ terms: { fee_cents: 4999, period: 'month', included_cents: 50, limits: {} } });
  });
  it('says what is wrong, per field', () => {
    const r = termsFromForm({
      fee: '50.999',
      included: '-1',
      atOnce: '0',
      models: [
        { pattern: '*', max: '0' },
        { pattern: '', max: '3' },
        { pattern: '*', max: '2' },
      ],
      storage: '1.5',
      delivery: 'lots',
    });
    expect('errors' in r && Object.keys(r.errors).sort()).toEqual([
      'atOnce',
      'delivery',
      'fee',
      'included',
      'model0',
      'model1',
      'storage',
    ]);
    const dup = termsFromForm({
      ...emptyTerms,
      models: [
        { pattern: '*', max: '2' },
        { pattern: '*', max: '3' },
      ],
    });
    expect('errors' in dup && dup.errors.model1).toBe('* is listed twice.');
  });
});

describe("the whole account's limit", () => {
  const team = { ...pro, limits: { inference_max_in_flight: 20, storage_gb: 500 } };
  it('is a line, a term, a field', () => {
    expect(limitLines(team.limits)).toEqual(['20 requests at once, all models', '500 GB storage']);
    expect(limitLines({ inference_max_in_flight: 20, inference: { models: { '*': { maxInFlight: 8 } } } })).toEqual([
      '20 requests at once, all models',
      '8 at most on each model',
    ]);
    expect(termsDiff(team, { ...team, limits: { ...team.limits, inference_max_in_flight: 24 } })).toEqual([
      { what: 'Requests, all models', from: '20 at once', to: '24 at once' },
    ]);
    const f = formFromTerms(team);
    expect(f.atOnce).toBe('20');
    expect(f.models).toEqual([]);
    const back = termsFromForm(f);
    expect('terms' in back && back.terms.limits).toEqual(team.limits);
  });
  it('lower is less', () => {
    expect(givesLess(team, { ...team, limits: { ...team.limits, inference_max_in_flight: 10 } })).toBe(true);
    expect(givesLess(team, { ...team, limits: { ...team.limits, inference_max_in_flight: 30 } })).toBe(false);
  });
});

describe('idFromName', () => {
  it('suggests an id the service takes', () => {
    expect(idFromName('Pro Plus')).toBe('pro-plus');
    expect(idFromName('  2026 Team!! ')).toBe('team');
  });
});

describe('givesLess', () => {
  const t = (over: Partial<AdminPlan>) => ({ ...pro, ...over });
  it('a higher fee, less included, a lower or new limit', () => {
    expect(givesLess(pro, t({ fee_cents: 5900 }))).toBe(true);
    expect(givesLess(pro, t({ included_cents: 500 }))).toBe(true);
    expect(givesLess(pro, t({ limits: { ...pro.limits, storage_gb: 100 } }))).toBe(true);
    expect(givesLess(free, t({ ...free, limits: { ...free.limits, delivery_gb_month: 10 } }))).toBe(true);
    // A model that had "*"'s 20 and now has its own 10.
    expect(
      givesLess(
        pro,
        t({
          limits: { ...pro.limits, inference: { models: { '*': { maxInFlight: 20 }, 'big-*': { maxInFlight: 10 } } } },
        }),
      ),
    ).toBe(true);
  });
  it('a lower fee, more included, a higher or removed limit', () => {
    expect(givesLess(pro, t({ fee_cents: 4000, included_cents: 2000 }))).toBe(false);
    expect(givesLess(pro, t({ limits: { ...pro.limits, storage_gb: undefined, delivery_gb_month: 900 } }))).toBe(false);
    expect(givesLess(pro, t({ limits: { ...pro.limits, inference: { models: { '*': { maxInFlight: 40 } } } } }))).toBe(
      false,
    );
    expect(givesLess(pro, pro)).toBe(false);
  });
});
