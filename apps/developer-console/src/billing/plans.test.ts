import { describe, expect, it } from 'vitest';

import {
  accountPlan,
  creditsSummary,
  trialCreditsReceived,
  deliveryAllowance,
  nextPeriod,
  planChangeError,
  planFees,
  planNamer,
  planLine,
  planLines,
  planState,
  restOfMonth,
  restOfMonthLabel,
  startNotice,
  cardCreditStrip,
  storageAllowance,
  termsInForce,
  trialLines,
  type Plan,
} from './plans';

const free: Plan = {
  id: 'free',
  name: 'Free',
  fee_cents: 0,
  period: 'month',
  included_cents: 0,
  limits: { inference_max_in_flight: 8, storage_gb: 50 },
};
const pro: Plan = {
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  period: 'month',
  included_cents: 1000,
  limits: { inference_max_in_flight: 20, storage_gb: 500, delivery_gb_month: 500 },
};
/** A plan from before the whole-account number: a cap per model only. */
const legacy: Plan = {
  ...free,
  id: 'legacy',
  name: 'Legacy',
  limits: { inference: { models: { '*': { maxInFlight: 8 } } } },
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
    expect(planLines(free)).toEqual(['8 requests at once, all models', '50 GB storage']);
    expect(planLines(legacy)).toEqual(['8 requests at once per model']);
    expect(
      planLines({
        ...pro,
        limits: { inference_max_in_flight: 20, inference: { models: { '*': { maxInFlight: 8 } } } },
      }),
    ).toEqual(['$10.00 of use included a month', '20 requests at once, all models', 'at most 8 on one model']);
    expect(planLines(pro)).toEqual([
      '$10.00 of use included a month',
      '20 requests at once, all models',
      '500 GB storage',
      '500 GB delivery a month',
    ]);
  });
});

describe('planLine', () => {
  it('states the plan and the next one up', () => {
    expect(planLine('free', [pro, free])).toEqual({
      now: 'Free: up to 8 requests at once across all models.',
      next: 'Pro: 20 at once for $50.00 a month.',
    });
    expect(planLine('pro', [free, pro])).toEqual({
      now: 'Pro: up to 20 requests at once across all models.',
      next: null,
    });
    expect(planLine('legacy', [legacy])?.now).toBe('Legacy: up to 8 requests at once per model.');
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
    expect(planState({ plan: 'pro', plan_status: 'active', plan_paid_by_card: true }, [free, pro], visa, now)).toEqual({
      name: 'Pro',
      fee: '$50.00 a month',
      detail: 'Next fee on Jan 1, to Visa •••• 4242',
      tone: 'neutral',
      replaceCard: false,
      payUrl: null,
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
  it('a failed fee is a warning that points to replacing the card', () => {
    const s = planState({ plan: 'pro', plan_status: 'past_due' }, [free, pro], visa, now);
    expect(s?.tone).toBe('warning');
    expect(s?.replaceCard).toBe(true);
    expect(s?.detail).toMatch(/replace the card/);
  });
  it('a failed fee with a page to pay it on offers that, even with a move scheduled', () => {
    const s = planState(
      {
        plan: 'pro',
        plan_status: 'past_due',
        plan_pay_url: 'https://invoice.stripe.com/i/1',
        plan_ends_at: '2027-01-01T00:00:00Z',
        next_plan: 'free',
      },
      [free, pro],
      visa,
      now,
    );
    expect(s?.payUrl).toBe('https://invoice.stripe.com/i/1');
    expect(s?.replaceCard).toBe(true);
    expect(s?.detail).toMatch(/Pay it now on Stripe/);
    expect(planState({ plan: 'pro', plan_status: 'past_due' }, [free, pro], visa, now)?.payUrl).toBeNull();
  });
  it('an ended plan says so, never a next fee', () => {
    const s = planState({ plan: 'pro', plan_status: 'canceled' }, [free, pro], visa, now);
    expect(s?.detail).toBe('This plan has ended. No more fees are charged.');
    expect(s?.replaceCard).toBe(false);
    expect(s?.fee).toBeNull();
  });
  it('a paid plan the cluster set (no card) claims no next fee', () => {
    expect(planState({ plan: 'pro', plan_paid_by_card: false }, [free, pro], visa, now)?.detail).toBeNull();
  });
  it('a free plan has no fee line', () => {
    expect(planState({ plan: 'free' }, [free, pro], null, now)).toEqual({
      name: 'Free',
      fee: 'No monthly fee',
      detail: null,
      tone: 'neutral',
      replaceCard: false,
      payUrl: null,
    });
    expect(planState(null, [free], null, now)).toBeNull();
  });
  it('a plan off the catalogue shows its own name, and a price only when the card pays it', () => {
    const terms = { id: 'acme', name: 'Acme', fee_cents: 90000 };
    expect(planState({ plan: 'acme', plan_terms: terms }, [free, pro], null, now)).toEqual({
      name: 'Acme',
      fee: null,
      detail: null,
      tone: 'neutral',
      replaceCard: false,
      payUrl: null,
    });
    const retired = { id: 'pro2025', name: 'Pro 2025', fee_cents: 4000 };
    const s = planState({ plan: 'pro2025', plan_terms: retired, plan_paid_by_card: true }, [free, pro], visa, now);
    expect(s?.fee).toBe('$40.00 a month');
    expect(s?.detail).toBe('Next fee on Jan 1, to Visa •••• 4242');
    expect(planState({ plan: 'legacy' }, [free, pro], null, now)?.name).toBe('legacy');
  });
});

describe('accountPlan', () => {
  it('the catalogue’s plan, else the account’s own terms', () => {
    const acme: Plan = { ...pro, id: 'acme', name: 'Acme' };
    expect(accountPlan({ plan: 'pro', plan_terms: acme }, [free, pro])).toBe(pro);
    expect(accountPlan({ plan: 'acme', plan_terms: acme }, [free, pro])).toBe(acme);
    expect(accountPlan({ plan: 'other', plan_terms: acme }, [free, pro])).toBeNull();
    expect(accountPlan(null, [free])).toBeNull();
  });
});

describe('termsInForce', () => {
  it('the account’s own terms for its plan, else the catalogue’s', () => {
    const pinned: Plan = { ...pro, fee_cents: pro.fee_cents - 1000, included_cents: 0 };
    expect(termsInForce({ plan: 'pro', plan_terms: pinned }, [free, pro])).toBe(pinned);
    expect(termsInForce({ plan: 'pro' }, [free, pro])).toBe(pro);
    expect(termsInForce({ plan: 'free', plan_terms: pinned }, [free, pro])).toBe(free);
    expect(termsInForce(null, [free])).toBeNull();
  });
});

describe('planNamer', () => {
  it('names a plan from the catalogue, the agreed plans, the account’s own, else its id capitalised', () => {
    const nameOf = planNamer([{ id: 'pro', name: 'Pro' }], [{ id: 'acme', name: 'Acme Custom' }], {
      id: 'pro2025',
      name: 'Pro 2025',
    });
    expect(nameOf('pro')).toBe('Pro');
    expect(nameOf('acme')).toBe('Acme Custom');
    expect(nameOf('pro2025')).toBe('Pro 2025');
    expect(nameOf('legacy')).toBe('Legacy');
    expect(planNamer(null, null)('free')).toBe('Free');
  });
});

describe('planChangeError', () => {
  it('maps the service’s code, never its text', () => {
    expect(planChangeError('card_declined')).toBe(
      'Your card was declined. Your plan stays as it is. You can replace the card on this page.',
    );
    for (const c of ['sold_out', 'plan_retired', 'conflict', 'paid_by_card'])
      expect(planChangeError(c)).toBe('This plan can’t be chosen right now. Your plan stays as it is.');
    expect(planChangeError(null)).toBe('Something went wrong and your plan stays as it is. Try again in a minute.');
    expect(planChangeError('internal')).toBe(planChangeError(null));
  });
});

describe('trialLines', () => {
  const trials = { signup_cents: 500, card_cents: 2000 };
  it('on the free plan, to someone with no card yet: the amounts the cluster gives', () => {
    expect(trialLines(free, trials, false)).toEqual([
      '$5.00 to try when you sign up',
      '$20.00 to try with your first card',
    ]);
    expect(trialLines(free, { signup_cents: 0, card_cents: 2000 }, false)).toEqual([
      '$20.00 to try with your first card',
    ]);
  });
  it('nothing on a paid plan, with a card on file, or when the cluster gives none', () => {
    expect(trialLines(pro, trials, false)).toEqual([]);
    expect(trialLines(free, trials, true)).toEqual([]);
    expect(trialLines(free, { signup_cents: 0, card_cents: 0 }, false)).toEqual([]);
    expect(trialLines(free, null, false)).toEqual([]);
  });
});

describe('planFees', () => {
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
    p('topup_card', 5000, '2026-11-18T00:00:00Z'),
    p('plan_fee', 5000, '2026-12-01T00:00:05Z', 'pro'),
    p('plan_fee', 5000, '2026-12-02T00:00:00Z', 'pro', 'failed'),
  ];
  const nameOf = (id: string) => (id === 'pro' ? 'Pro' : id);

  it('the first, prorated month (mockup board 10)', () => {
    expect(planFees(ps, '2026-11', nameOf)).toEqual([
      { plan: 'Pro', item: 'Pro plan, 11–30 Nov', sub: 'paid by card, Nov 11', amount: 33.33 },
    ]);
  });
  it('a whole month (mockup board 9); a failed fee is not on the bill', () => {
    expect(planFees(ps, '2026-12', nameOf)).toEqual([
      { plan: 'Pro', item: 'Pro plan, December', sub: 'paid by card, Dec 1', amount: 50 },
    ]);
  });
  it('nothing for a month with no plan fee, or while payments load', () => {
    expect(planFees(ps, '2026-10', nameOf)).toEqual([]);
    expect(planFees(null, '2026-11', nameOf)).toEqual([]);
  });
});

describe('startNotice', () => {
  it('states the card trial only when the cluster gives one and there is no card yet', () => {
    expect(startNotice({ signup_cents: 100, card_cents: 2000 }, false)).toBe(
      'Add a card to start: you get $20.00 to try, then pay only for what you use.',
    );
    expect(startNotice({ signup_cents: 100, card_cents: 2000 }, true)).toBe(
      'Add funds to start: you pay only for what you use.',
    );
    expect(startNotice({ signup_cents: 0, card_cents: 0 }, false)).toBe(
      'Add funds to start: you pay only for what you use.',
    );
    expect(startNotice(null, false)).toBe('Add funds to start: you pay only for what you use.');
  });
});

describe('storage and delivery allowances (boards 7 and 8)', () => {
  it('the plan’s allowance', () => {
    expect(storageAllowance(pro)).toBe('500 GB of storage on Pro');
    expect(deliveryAllowance(pro)).toBe('500 GB a month on Pro');
  });
  it('a plan with no such limit says so; unknown is nothing', () => {
    expect(storageAllowance({ ...free, limits: {} })).toBe('No storage limit on Free');
    expect(deliveryAllowance(free)).toBe('No monthly delivery limit on Free');
    expect(storageAllowance(null)).toBeNull();
    expect(deliveryAllowance(null)).toBeNull();
  });
});

describe('cardCreditStrip', () => {
  it('offers the card trial to an account with no card', () => {
    expect(cardCreditStrip({ signup_cents: 0, card_cents: 1000, full_cents: 1000 }, false, 0)).toBe(
      'Add a card to get $10.00 in credits. Nothing is charged until they are used.',
    );
  });
  it('states what the card unlocks once the sign-up credit was received', () => {
    expect(cardCreditStrip({ signup_cents: 100, card_cents: 900, full_cents: 1000 }, false, 1)).toBe(
      'Add a card to unlock $9.00 more in credits. Nothing is charged until they are used.',
    );
    expect(cardCreditStrip({ signup_cents: 100, card_cents: 950 }, false, 1)).toBe(
      'Add a card to unlock $9.50 more in credits. Nothing is charged until they are used.',
    );
  });
  it('offers the missed sign-up credit too when none was received', () => {
    expect(cardCreditStrip({ signup_cents: 100, card_cents: 900 }, false, 0)).toBe(
      'Add a card to get $10.00 in credits. Nothing is charged until they are used.',
    );
  });
  it('is null with a card, with no card trial, before the plans load, or with nothing left', () => {
    expect(cardCreditStrip({ signup_cents: 0, card_cents: 1000 }, true, 0)).toBeNull();
    expect(cardCreditStrip({ signup_cents: 100, card_cents: 0 }, false, 0)).toBeNull();
    expect(cardCreditStrip(null, false, 0)).toBeNull();
    expect(cardCreditStrip({ signup_cents: 100, card_cents: 900 }, false, 10)).toBeNull();
  });
});

describe('credits summary', () => {
  const pay = (reason: string, amount_cents: number, status = 'succeeded') =>
    ({ kind: 'credit', reason, amount_cents, status, created_at: '2026-12-01T00:00:00Z' }) as never;
  it('sums the trial credits only', () => {
    expect(
      trialCreditsReceived([pay('trial_signup', 100), pay('included', 5000), pay('trial_card', 900, 'failed')]),
    ).toBe(1);
  });
  it('says what a card unlocks until there is one', () => {
    const trials = { signup_cents: 100, card_cents: 900, full_cents: 1000 };
    expect(creditsSummary(trials, false, 1)).toEqual({ received: 1, unlock: 9, full: 10 });
    expect(creditsSummary(trials, true, 10)).toEqual({ received: 10, unlock: null, full: 10 });
    expect(creditsSummary({ signup_cents: 0, card_cents: 1000 }, false, 0)).toEqual({
      received: 0,
      unlock: 10,
      full: 10,
    });
    expect(creditsSummary(null, false, 0)).toEqual({ received: 0, unlock: null, full: null });
  });
});
