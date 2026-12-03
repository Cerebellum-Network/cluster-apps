import { describe, expect, it } from 'vitest';

import { planBill, planLine, planLines, planState, restOfMonth, restOfMonthLabel, nextPeriod, type Plan } from './plans';

const free: Plan = {
  id: 'free',
  name: 'Free',
  fee_cents: 0,
  period: 'month',
  included_cents: 0,
  limits: { inference: { models: { '*': { maxInFlight: 8 } } }, storage_gb: 50 },
};
const pro: Plan = {
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  period: 'month',
  included_cents: 1000,
  limits: { inference: { models: { '*': { maxInFlight: 20 } } }, storage_gb: 500, delivery_gb_month: 500 },
};

describe('restOfMonth', () => {
  it('prorates to the 1st, UTC, like the mockup (Pro from Nov 11: $33.33, $6.67 included)', () => {
    const nov11 = new Date(Date.UTC(2026, 10, 11));
    expect(restOfMonth(5000, nov11)).toBe(3333);
    expect(restOfMonth(1000, nov11)).toBe(667);
  });
  it('is the whole amount on the 1st and nothing for nothing', () => {
    expect(restOfMonth(5000, new Date(Date.UTC(2026, 11, 1)))).toBe(5000);
    expect(restOfMonth(0, new Date(Date.UTC(2026, 10, 11)))).toBe(0);
  });
  it('rolls over the year', () => {
    expect(nextPeriod(new Date(Date.UTC(2026, 11, 31, 23)))).toEqual(new Date(Date.UTC(2027, 0, 1)));
    expect(restOfMonth(3100, new Date(Date.UTC(2026, 11, 31)))).toBe(100);
  });
});

describe('restOfMonthLabel', () => {
  it('names today to the month end', () => {
    expect(restOfMonthLabel(new Date(Date.UTC(2026, 10, 11, 9)))).toBe('11–30 Nov');
    expect(restOfMonthLabel(new Date(Date.UTC(2026, 10, 30, 9)))).toBe('30 Nov');
  });
});

describe('planLines', () => {
  it('lists only what the plan sets', () => {
    expect(planLines(free)).toEqual(['8 requests at once per model', '50 GB storage']);
    expect(planLines(pro)).toEqual([
      '$10.00 of use included a month',
      '20 requests at once per model',
      '500 GB storage',
      '500 GB delivery a month',
    ]);
  });
});

describe('planLine', () => {
  it('states the plan and the next one up', () => {
    expect(planLine('free', [pro, free])).toEqual({
      now: 'Free: up to 8 requests at once per model.',
      next: 'Pro: 20 at once for $50.00 a month.',
    });
    expect(planLine('pro', [free, pro])).toEqual({ now: 'Pro: up to 20 requests at once per model.', next: null });
  });
  it('is nothing while unknown, or for a plan not in the catalogue', () => {
    expect(planLine(undefined, [free])).toBeNull();
    expect(planLine('free', null)).toBeNull();
    expect(planLine('custom', [free, pro])).toBeNull();
  });
});

describe('planState', () => {
  const now = new Date(Date.UTC(2026, 11, 10));
  const visa = { brand: 'visa', last4: '4242' };
  it('a paid plan names its next fee and card', () => {
    expect(planState({ plan: 'pro', plan_status: 'active' }, [free, pro], visa, now)).toEqual({
      name: 'Pro',
      fee: '$50.00 a month',
      detail: 'Next fee on Jan 1 to card ···· 4242',
      tone: 'neutral',
    });
  });
  it('a move at the period end wins over the next fee', () => {
    const s = planState(
      { plan: 'pro', plan_status: 'active', plan_ends_at: '2027-01-01T00:00:00Z', next_plan: 'free' },
      [free, pro],
      visa,
      now,
    );
    expect(s?.detail).toBe('Moves to Free on Jan 1');
  });
  it('a failed fee is a warning', () => {
    expect(planState({ plan: 'pro', plan_status: 'past_due' }, [free, pro], visa, now)?.tone).toBe('warning');
  });
  it('a free plan has no fee line; a private plan shows its id', () => {
    expect(planState({ plan: 'free' }, [free, pro], null, now)).toEqual({
      name: 'Free',
      fee: 'No monthly fee',
      detail: null,
      tone: 'neutral',
    });
    expect(planState({ plan: 'custom' }, [free, pro], null, now)?.name).toBe('custom');
    expect(planState(null, [free], null, now)).toBeNull();
  });
});

describe('planBill', () => {
  const p = (kind: string, cents: number, at: string, reason: string | null = null, status = 'succeeded') => ({
    kind,
    status,
    amount_cents: cents,
    created_at: at,
    reason,
  });
  const ps = [
    p('plan_fee', 3333, '2026-11-11T09:00:00Z', 'pro'),
    p('credit', 667, '2026-11-11T09:00:01Z', 'included'),
    p('credit', 100, '2026-11-11T08:00:00Z', 'trial_signup'),
    p('topup_card', 5000, '2026-11-18T00:00:00Z'),
    p('plan_fee', 5000, '2026-12-01T00:00:05Z', 'pro'),
    p('credit', 1000, '2026-12-01T00:00:06Z', 'included'),
    p('plan_fee', 5000, '2026-12-02T00:00:00Z', 'pro', 'failed'),
  ];
  const nameOf = (id: string) => (id === 'pro' ? 'Pro' : id);

  it('the first, prorated month (mockup board 10)', () => {
    expect(planBill(ps, '2026-11', nameOf)).toEqual({
      fees: [{ item: 'Pro plan, 11–30 Nov', sub: 'paid by card, Nov 11', amount: 33.33 }],
      included: [{ item: 'Included with Pro', sub: 'prorated, 11–30 Nov', amount: -6.67 }],
      feeTotal: 33.33,
      includedTotal: -6.67,
      plan: 'Pro',
    });
  });

  it('a whole month (mockup board 9); a failed fee is not on the bill', () => {
    const dec = planBill(ps, '2026-12', nameOf);
    expect(dec.fees).toEqual([{ item: 'Pro plan, December', sub: 'paid by card, Dec 1', amount: 50 }]);
    expect(dec.included).toEqual([{ item: 'Included with Pro', sub: 'December', amount: -10 }]);
  });

  it('nothing for a month with no plan fee, or while payments load', () => {
    expect(planBill(ps, '2026-10', nameOf)).toEqual({ fees: [], included: [], feeTotal: 0, includedTotal: 0, plan: 'your plan' });
    expect(planBill(null, '2026-11', nameOf).fees).toEqual([]);
  });
});
