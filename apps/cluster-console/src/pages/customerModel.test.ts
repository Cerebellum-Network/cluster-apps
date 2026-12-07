import { describe, expect, it } from 'vitest';

import { PaymentError } from '../api/accounts';
import type { AccountLimits, Balance, Transaction } from '../api/customer';

import {
  cere,
  draftOf,
  idempotencyFor,
  lastsFor,
  limitRows,
  ownFrom,
  parseLimit,
  planChangeError,
  planLine,
  runwayDays,
  TX_LABEL,
  txAmount,
  txDetails,
} from './customerModel';

const bal = (usd: number, directPlanck = '0'): Balance => ({
  cere_planck: '0',
  usd_cents: Math.floor(usd * 100),
  usd_micros: Math.round(usd * 1e6),
  direct_planck: directPlanck,
});

describe('deposit', () => {
  it('reads CERE from planck exactly', () => {
    expect(cere('0')).toBe(0);
    expect(cere('12345000000')).toBeCloseTo(1.2345);
    expect(cere('123456789012345678901234')).toBeCloseTo(12_345_678_901_234.568, 2);
    expect(cere('not a number')).toBe(0);
  });

  it('lasts as long as it covers the period’s spend, and says nothing it cannot', () => {
    // $30 at $2 a day over 24 h → 15 days; the same spend over 7 days → 105 days.
    expect(runwayDays(bal(30), 2, 24)).toBeCloseTo(15);
    expect(runwayDays(bal(30), 2, 168)).toBeCloseTo(105);
    expect(runwayDays(bal(30), 0, 24)).toBeNull();
    expect(runwayDays(bal(30), null, 24)).toBeNull();
    expect(runwayDays(null, 2, 24)).toBeNull();
    // CERE put on directly has no dollar figure and is charged first.
    expect(runwayDays(bal(30, '10000000000'), 2, 24)).toBeNull();
  });

  it('says how long in words', () => {
    expect([0, 0.4, 15.4, 400].map(lastsFor)).toEqual([
      'nothing left',
      'lasts less than a day',
      'lasts about 15 days',
      'lasts over a year',
    ]);
  });
});

const LIMITS: AccountLimits = {
  account: 'aa',
  plan: 'pro',
  plan_limits: {
    inference_max_in_flight: 20,
    inference: { models: { 'glm-5.3': { maxInFlight: 16 }, '*': { maxInFlight: 8 } } },
    storage_gb: 500,
  },
  override: { storage_gb: 1000, inference: { models: { 'qwen3-32b': { maxInFlight: 12 }, 'glm-5.3': null } } },
  limits: {
    inference_max_in_flight: 20,
    inference: { models: { 'qwen3-32b': { maxInFlight: 12 }, '*': { maxInFlight: 8 } } },
    storage_gb: 1000,
  },
};

describe('limits', () => {
  const rows = limitRows(LIMITS);

  it('lists the account-wide cap, each model (the rest last), storage and delivery', () => {
    expect(rows.map((r) => r.key)).toEqual([
      'all',
      'model:glm-5.3',
      'model:qwen3-32b',
      'model:*',
      'storage',
      'delivery',
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.all).toMatchObject({ plan: 20, own: undefined, applies: 20 });
    expect(by['model:glm-5.3']).toMatchObject({ plan: 16, own: null, applies: null });
    expect(by['model:qwen3-32b']).toMatchObject({ plan: null, own: 12, applies: 12 });
    expect(by.storage).toMatchObject({ plan: 500, own: 1000, applies: 1000, min: 0 });
    expect(by.delivery).toMatchObject({ plan: null, own: undefined, applies: null });
    expect(rows.map(draftOf)).toEqual(['', 'no limit', '12', '', '1000', '']);
  });

  it('reads a field: empty is the plan’s, “no limit” lifts it, else a whole number at its least', () => {
    expect(parseLimit('', 1)).toEqual({ value: undefined });
    expect(parseLimit(' No Limit ', 1)).toEqual({ value: null });
    expect(parseLimit('12', 1)).toEqual({ value: 12 });
    expect(parseLimit('0', 0)).toEqual({ value: 0 });
    expect(parseLimit('0', 1)).toHaveProperty('error');
    expect(parseLimit('1.5', 1)).toHaveProperty('error');
  });

  it('gives back what it read, and builds the own limits from the fields', () => {
    const same = ownFrom(rows, Object.fromEntries(rows.map((r) => [r.key, draftOf(r)])));
    expect(same).toEqual({ own: LIMITS.override });
    expect(ownFrom(rows, { all: '30', delivery: '0' })).toEqual({
      own: { inference_max_in_flight: 30, delivery_gb_month: 0 },
    });
    expect(ownFrom(rows, {})).toEqual({ own: null });
    expect(ownFrom(rows, { all: 'lots' })).toEqual({ error: 'All models together: a whole number, or "no limit"' });
  });

  it('says the plan’s limits in one line', () => {
    expect(planLine(LIMITS.plan_limits)).toBe('inference 20 at once · 2 model caps · storage 500 GB');
    expect(planLine({})).toBe('no limits');
  });
});

describe('transactions', () => {
  const t = (o: Partial<Transaction>): Transaction => ({
    type: 'charge',
    at: '2026-12-04T11:40:00Z',
    usd_cents: 5,
    usd_micros: 51_000,
    ...o,
  });
  const at = (iso: string) => iso.slice(11, 16);

  it('signs the amount by what it did to the deposit', () => {
    expect(txAmount(t({}))).toEqual({ usd: 0.051, sign: '−' });
    expect(txAmount(t({ type: 'topup', usd_micros: 80_000_000 }))).toEqual({ usd: 80, sign: '+' });
    expect(txAmount(t({ type: 'plan_fee', usd_micros: 50_000_000 }))).toEqual({ usd: 50, sign: '−' });
  });

  it('says what each was', () => {
    expect(txDetails(t({ period_start: '2026-12-04T11:20:00Z' }), at)).toBe('Use 11:20 – 11:40');
    expect(txDetails(t({ period_start: '2026-12-04T11:20:00Z', direct_planck: '5000000000' }), at)).toBe(
      'Use 11:20 – 11:40 · 0.5 CERE',
    );
    expect(txDetails(t({ type: 'topup', card_last4: '4242', status: 'succeeded' }), at)).toBe('Card •••• 4242');
    expect(txDetails(t({ type: 'plan_fee', plan: 'pro' }), at)).toBe('pro · card · balance unchanged');
    expect(txDetails(t({ type: 'credit', reason: 'trial_signup' }), at)).toBe('Trial on sign-up');
    expect(txDetails(t({ type: 'credit', reason: 'goodwill for the outage' }), at)).toBe('goodwill for the outage');
  });
});

describe('planChangeError', () => {
  it('names the refusals the manager can act on', () => {
    expect(planChangeError(new PaymentError(409, 'paid_by_card', 'x'))).toMatch(/pays its plan by card/);
    expect(planChangeError(new PaymentError(409, 'plan_retired', 'x'))).toBe(
      'That plan is retired and takes no new accounts.',
    );
    expect(planChangeError(new PaymentError(409, 'other', 'boom'))).toBe('Could not change the plan: boom');
    expect(planChangeError(new PaymentError(403, 'not_allowed', 'x'))).toBe(
      'Could not change the plan: This wallet is not the cluster’s manager on the blockchain.',
    );
  });
});

describe('idempotencyFor', () => {
  it('keeps the key for the same request and mints one for another', () => {
    let n = 0;
    const mint = () => `k${++n}`;
    const first = idempotencyFor(null, 'pro', mint);
    expect(idempotencyFor(first, 'pro', mint)).toBe(first);
    expect(idempotencyFor(first, 'team', mint)).toEqual({ sig: 'team', key: 'k2' });
  });
});

describe('transaction wording', () => {
  it('calls the included use a plan credit', () => {
    expect(TX_LABEL.plan_credit).toBe('Plan credit');
    expect(TX_LABEL.plan_fee).toBe('Plan fee');
  });
});
