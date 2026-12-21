import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

import { usd, usdExact, usdBalance, money, signedMoney, monthLabel, brandName, runway } from './format';
import { paymentStatus, topupNote, transactionRow, transactionsToCsv } from './model';
import type { Account, Payment, Transaction } from './api';
import {
  ApiError,
  accountLoadError,
  balanceUsd,
  isUnconfirmed,
  paymentApi,
  toCents,
  type BillingAuth,
  type CardSummary,
} from './api';
import {
  cardReturnStatus,
  cardSignature,
  readCheckoutAmount,
  readPlanCheckout,
  saveCheckoutAmount,
  savePlanCheckout,
  topUpProgress,
  topUpBanner,
  topUpAdding,
} from './checkout';
import { shouldRegister } from './register';
import { resourceState } from './resourceState';

/**
 * These pin the billing port's pure layer (format + model), copied byte-for-byte
 * from the billing-console prototype. If a refactor here drifts from the
 * prototype's output, these break — the port's contract, not an exhaustive suite.
 */
const pay = (over: Partial<Payment>): Payment => ({
  id: 'p',
  account: 'abc',
  kind: 'topup_card',
  amount_cents: 1000,
  currency: 'usd',
  status: 'succeeded',
  funding_status: 'finalized',
  checkout_url: null,
  failure: null,
  created_at: '2026-11-05T00:00:00Z',
  ...over,
});

describe('format', () => {
  it('usd: cents, sub-cent 3-sig-fig, zero, negative', () => {
    expect(usd('12.5')).toBe('$12.50');
    expect(usd(0)).toBe('$0.00');
    expect(usd(null)).toBe('—');
    expect(usd(0.00342)).toBe('$0.00342');
    expect(usd(-1.2)).toBe('−$1.20');
  });

  it('usdBalance keeps sub-cent precision', () => {
    expect(usdBalance(236.5)).toBe('$236.50');
    expect(usdBalance(199.997914)).toBe('$199.997914');
  });

  it('money: cents, "< $0.01" below a cent, zero, negative, null', () => {
    expect(money('12.5')).toBe('$12.50');
    expect(money(0)).toBe('$0.00');
    expect(money(null)).toBe('—');
    expect(money(0.00342)).toBe('< $0.01'); // sub-cent is not shown as "$0.00342"
    expect(money(0.004)).toBe('< $0.01');
    expect(money(0.01)).toBe('$0.01');
    expect(money(-1.2)).toBe('−$1.20');
    expect(money(1234.5)).toBe('$1,234.50');
  });

  it('signedMoney: credit/debit signs incl. sub-cent', () => {
    expect(signedMoney(20)).toBe('+$20.00');
    expect(signedMoney(-0.81)).toBe('−$0.81');
    expect(signedMoney(0.003)).toBe('+< $0.01');
    expect(signedMoney(-0.003)).toBe('−< $0.01');
    expect(signedMoney(0)).toBe('$0.00');
  });

  it('monthLabel / brandName', () => {
    expect(monthLabel('2026-09')).toBe('September 2026');
    expect(brandName('visa')).toBe('Visa');
    expect(brandName(null)).toBe('Card');
  });

  it('runway buckets', () => {
    expect(runway(100, 0).text).toBe('more than 12 months');
    expect(runway(1, 2).text).toBe('less than a day');
    expect(runway(30, 1).text).toBe('about 30 days');
  });
});

describe('payment rows', () => {
  it('a paid top-up is "added" only once its deposit is finalized', () => {
    expect(paymentStatus(pay({ funding_status: null })).label).toBe('Adding to balance');
    expect(paymentStatus(pay({ funding_status: 'in_block' })).label).toBe('Adding to balance');
    expect(paymentStatus(pay({ funding_status: 'finalized' }))).toEqual({ label: 'Added', tone: 'success' });
    expect(paymentStatus(pay({ funding_status: 'held' }))).toEqual({ label: 'On hold', tone: 'warning' });
    expect(paymentStatus(pay({ funding_status: 'failed' })).tone).toBe('warning');
  });

  it('a plan fee is paid, not added; a decline names itself', () => {
    expect(paymentStatus(pay({ kind: 'plan_fee', funding_status: null })).label).toBe('Paid');
    expect(paymentStatus(pay({ status: 'failed', failure: 'card_declined' })).label).toBe('Declined');
    expect(paymentStatus(pay({ status: 'failed', failure: null })).label).toBe('Failed');
    expect(paymentStatus(pay({ status: 'checkout_open' })).label).toBe('Awaiting payment');
    expect(paymentStatus(pay({ status: 'created', funding_status: null })).label).toBe('Not completed');
  });
});

describe('transactions (board dv_13_bill)', () => {
  const topup: Transaction = {
    type: 'topup',
    at: '2026-12-01T09:12:00Z',
    usd_cents: 1000,
    payment_id: 'p1',
    card_last4: '4242',
    status: 'succeeded',
  };
  const charge: Transaction = {
    type: 'charge',
    at: '2026-12-02T11:40:00Z',
    period_start: '2026-12-02T11:20:00Z',
    usd_cents: 42,
    direct_planck: '0',
  };

  it('a top-up: money in, the card, UTC time', () => {
    expect(transactionRow(topup)).toEqual({
      key: 'p1',
      when: 'Dec 1, 09:12',
      label: 'Top-up',
      tone: 'success',
      amount: '+$10.00',
      credit: true,
      details: 'Card •••• 4242',
    });
  });

  it('a top-up whose money went back is not shown as added', () => {
    expect(transactionRow({ ...topup, card_last4: undefined, status: 'refunded' })).toMatchObject({
      tone: 'neutral',
      amount: '$10.00',
      credit: false,
      details: 'Card top-up · refunded',
    });
    expect(transactionRow({ ...topup, status: 'disputed' }).details).toBe('Card •••• 4242 · disputed with your bank');
  });

  it('a charge: money out, empty details; one only on direct CERE is shown in CERE', () => {
    expect(transactionRow(charge)).toMatchObject({
      when: 'Dec 2, 11:40',
      label: 'Charge',
      amount: '−$0.42',
      credit: false,
      details: '',
    });
    const cere = transactionRow({ ...charge, usd_cents: 0, direct_planck: '125000000000' });
    expect(cere.amount).toBe('−12.5 CERE');
    expect(cere.details).toBe('');
    expect(transactionRow({ ...charge, direct_planck: '10000000000' }).details).toBe('and 1 CERE');
  });

  it('a sub-cent charge uses usd_micros and is never hidden by cents rounding to 0', () => {
    const r = transactionRow({ ...charge, usd_cents: 0, usd_micros: 314, direct_planck: undefined });
    expect(r.amount).toBe('−$0.000314');
    expect(transactionRow({ ...topup, usd_micros: 5_000_000 }).amount).toBe('+$5.00');
    expect(transactionRow({ ...charge, usd_micros: undefined }).amount).toBe('−$0.42');
  });

  const fee: Transaction = {
    type: 'plan_fee',
    at: '2026-12-01T00:00:00Z',
    usd_cents: 5000,
    usd_micros: 50_000_000,
    payment_id: 'f1',
    card_last4: '4242',
    status: 'succeeded',
    plan: 'pro',
  };
  const included: Transaction = {
    type: 'plan_credit',
    at: '2026-12-01T00:00:05Z',
    usd_cents: 2000,
    usd_micros: 20_000_000,
    payment_id: 'c1',
    status: 'succeeded',
  };

  it('a plan fee: paid by card, never from the balance; a plan credit: money in', () => {
    expect(transactionRow(fee, 0, (id) => (id === 'pro' ? 'Pro' : id))).toEqual({
      key: 'f1',
      when: 'Dec 1, 00:00',
      label: 'Plan fee',
      tone: 'neutral',
      amount: '−$50.00',
      credit: false,
      details: 'Pro plan · paid by card •••• 4242, not from your balance',
    });
    expect(transactionRow({ ...fee, card_last4: undefined, plan: 'team' }).details).toBe(
      'Team plan · paid by card, not from your balance',
    );
    expect(transactionRow(included)).toEqual({
      key: 'c1',
      when: 'Dec 1, 00:00',
      label: 'Plan credit',
      tone: 'success',
      amount: '+$20.00',
      credit: true,
      details: 'Included use, added to your balance',
    });
  });

  const trial: Transaction = {
    type: 'credit',
    at: '2026-12-01T00:00:09Z',
    usd_cents: 500,
    usd_micros: 5_000_000,
    payment_id: 't1',
    status: 'succeeded',
    reason: 'trial_signup',
  };

  it("a credit (a trial, the cluster's): money in, never a charge", () => {
    expect(transactionRow(trial)).toEqual({
      key: 't1',
      when: 'Dec 1, 00:00',
      label: 'Credit',
      tone: 'success',
      amount: '+$5.00',
      credit: true,
      details: 'Sign-up credit, added to your balance',
    });
    expect(transactionRow({ ...trial, reason: 'trial_card' }).details).toBe(
      'Credit for adding a card, added to your balance',
    );
    expect(transactionRow({ ...trial, reason: 'goodwill' }).details).toBe(
      'Credit from the cluster, added to your balance',
    );
  });

  it('CSV: a plan fee is negative and names its plan, a plan credit and a credit are positive', () => {
    const csv = transactionsToCsv([fee, included, trial]).split('\n');
    expect(csv[1]).toBe('2026-12-01T00:00:00Z,Plan fee,-50.00,,4242,succeeded,f1,pro');
    expect(csv[2]).toBe('2026-12-01T00:00:05Z,Plan credit,20.00,,,succeeded,c1,');
    expect(csv[3]).toBe('2026-12-01T00:00:09Z,Credit,5.00,,,succeeded,t1,');
  });

  it('CSV: signed dollars, a charge negative, quoted when needed', () => {
    const csv = transactionsToCsv([topup, { ...charge, direct_planck: '10000000000' }]).split('\n');
    expect(csv[0]).toBe('Date (UTC),Type,Amount (USD),CERE deposited directly,Card,Status,Payment ID,Plan');
    expect(csv[1]).toBe('2026-12-01T09:12:00Z,Top-up,10.00,,4242,succeeded,p1,');
    expect(csv[2]).toBe('2026-12-02T11:40:00Z,Charge,-0.42,-1,,,,');
    expect(transactionsToCsv([{ ...charge, usd_cents: 0, usd_micros: 314 }]).split('\n')[1]).toContain(
      'Charge,-0.000314',
    );
  });
});

describe('usdExact', () => {
  it('whole cents and sub-cent precision', () => {
    expect(usdExact(5)).toBe('$5.00');
    expect(usdExact(1234.5)).toBe('$1,234.50');
    expect(usdExact(4.999686)).toBe('$4.999686');
    expect(usdExact(0.000313)).toBe('$0.000313');
    expect(usdExact(0.0015)).toBe('$0.0015');
    expect(usdExact(0)).toBe('$0.00');
    expect(usdExact(-0.42)).toBe('−$0.42');
    expect(usdExact(1e-9)).toBe('< $0.000001');
    expect(usdExact(null)).toBe('—');
  });
  it('balance uses usd_micros, falls back to cents', () => {
    const acc = (balance: object) => ({ balance }) as Account;
    expect(usdExact(balanceUsd(acc({ usd_cents: 499, usd_micros: 4_999_686 })))).toBe('$4.999686');
    expect(usdExact(balanceUsd(acc({ usd_cents: 499 })))).toBe('$4.99');
  });
});

describe('payment-service client', () => {
  const BASE = 'https://pay.test';
  const ACCT = 'ab'.repeat(32);
  type Seen = { url: string; method: string; auth: string | null; key: string | null; body: unknown };
  const seen: Seen[] = [];
  const respond = (...answers: [number, unknown][]) => {
    seen.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const h = new Headers(init?.headers);
        seen.push({
          url,
          method: init?.method ?? 'GET',
          auth: h.get('Authorization'),
          key: h.get('Idempotency-Key'),
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body ?? null),
        });
        const [status, body] = answers.shift() ?? [500, {}];
        return new Response(JSON.stringify(body), { status });
      }),
    );
  };
  const auth = (): BillingAuth & { minted: string[] } => {
    let n = 0;
    const minted: string[] = [];
    return {
      minted,
      getToken: async () => (minted.length ? minted[minted.length - 1] : (minted.push(`t${n++}`), minted[0])),
      refresh: async () => (minted.push(`t${n++}`), minted[minted.length - 1]),
    };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('sends the delegation token, and on a 401 re-mints once and retries', async () => {
    const a = auth();
    respond([401, { error: { code: 'unauthorized', message: 'expired' } }], [200, { account: ACCT, attention: [] }]);
    await paymentApi(a, BASE).account(ACCT);
    expect(seen.map((s) => s.auth)).toEqual(['Bearer t0', 'Bearer t1']);
    expect(seen[0].url).toBe(`${BASE}/v1/accounts/${ACCT}`);
  });

  it('a second 401 is the answer, not a loop', async () => {
    respond(
      [401, { error: { code: 'unauthorized', message: 'no' } }],
      [401, { error: { code: 'unauthorized', message: 'still no' } }],
    );
    await expect(paymentApi(auth(), BASE).account(ACCT)).rejects.toMatchObject({
      status: 401,
      code: 'unauthorized',
      message: 'still no',
    });
    expect(seen).toHaveLength(2);
  });

  it('a token the wallet will not mint is a definite refusal, and nothing is sent', async () => {
    respond();
    const broken: BillingAuth = {
      getToken: () => Promise.reject(new Error('popup')),
      refresh: () => Promise.reject(new Error('popup')),
    };
    const e = await paymentApi(broken, BASE)
      .topUp(ACCT, 100, false, 'k')
      .catch((x) => x);
    expect(e).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(isUnconfirmed(e)).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it('reads the {"error": {code, message}} envelope', async () => {
    respond([402, { error: { code: 'card_declined', message: 'Your card was declined.' } }]);
    await expect(paymentApi(auth(), BASE).topUp(ACCT, 2500, false, 'k')).rejects.toMatchObject({
      status: 402,
      code: 'card_declined',
      message: 'Your card was declined.',
    });
  });

  it('statements: the months as served; none before registration; null when the route is missing', async () => {
    const dec = {
      month: '2026-12',
      status: 'open',
      totals: { payments_in_cents: 1000, charges_usd_cents: 480 },
      estimate: { month_total_cents: 900, runway_days: 41 },
      csv_url: null,
    };
    respond([200, { statements: [dec] }]);
    expect(await paymentApi(auth(), BASE).statements(ACCT)).toEqual([dec]);
    expect(seen[0].url).toBe(`${BASE}/v1/accounts/${ACCT}/statements`);
    respond([404, { error: { code: 'not_registered', message: 'account is not registered' } }]);
    expect(await paymentApi(auth(), BASE).statements(ACCT)).toEqual([]);
    respond([404, { error: { code: 'not_found', message: 'Not Found' } }]);
    expect(await paymentApi(auth(), BASE).statements(ACCT)).toBeNull();
    respond([503, { error: { code: 'unavailable', message: 'down' } }]);
    await expect(paymentApi(auth(), BASE).statements(ACCT)).rejects.toMatchObject({ status: 503 });
  });

  it('transactions: a page by type and cursor; none before registration; null when the route is missing', async () => {
    const page = { transactions: [{ type: 'charge', at: '2026-12-02T11:40:00Z', usd_cents: 42 }], next_cursor: 'c2' };
    respond([200, page]);
    expect(await paymentApi(auth(), BASE).transactions(ACCT, 'charge', 'c1')).toEqual(page);
    expect(seen[0].url).toBe(`${BASE}/v1/accounts/${ACCT}/transactions?type=charge&cursor=c1`);
    respond([200, page]);
    await paymentApi(auth(), BASE).transactions(ACCT);
    expect(seen[0].url).toBe(`${BASE}/v1/accounts/${ACCT}/transactions`);
    respond([404, { error: { code: 'not_registered', message: 'account is not registered' } }]);
    expect(await paymentApi(auth(), BASE).transactions(ACCT)).toEqual({ transactions: [], next_cursor: null });
    respond([404, { error: { code: 'not_found', message: 'Not Found' } }]);
    expect(await paymentApi(auth(), BASE).transactions(ACCT)).toBeNull();
  });

  it('allTransactions follows the cursor to the last page, up to the cap', async () => {
    const t = (n: number) => ({ type: 'charge', at: `2026-12-0${n}T00:00:00Z`, usd_cents: n });
    respond(
      [200, { transactions: [t(3), t(2)], next_cursor: 'c2' }],
      [200, { transactions: [t(1)], next_cursor: null }],
    );
    expect((await paymentApi(auth(), BASE).allTransactions(ACCT, 'charge')).map((x) => x.usd_cents)).toEqual([3, 2, 1]);
    expect(seen.map((x) => x.url)).toEqual([
      `${BASE}/v1/accounts/${ACCT}/transactions?type=charge`,
      `${BASE}/v1/accounts/${ACCT}/transactions?type=charge&cursor=c2`,
    ]);
  });

  it('not_registered is a null account and a null balance; any other 404 is an error', async () => {
    respond([404, { error: { code: 'not_registered', message: 'account is not registered' } }]);
    expect(await paymentApi(auth(), BASE).account(ACCT)).toBeNull();
    respond([404, { error: { code: 'not_registered', message: 'account is not registered' } }]);
    expect(await paymentApi(auth(), BASE).balance(ACCT)).toBeNull();
    respond([404, { error: { code: 'not_found', message: 'no' } }]);
    await expect(paymentApi(auth(), BASE).account(ACCT)).rejects.toMatchObject({ status: 404 });
  });

  it('balance is the on-chain deposit in dollars; an unread balance is an error, not $0', async () => {
    respond([200, { account: ACCT, balance: { cere_planck: '1', usd_cents: 2550 }, attention: [] }]);
    expect(await paymentApi(auth(), BASE).balance(ACCT)).toBe(25.5);
    respond([200, { account: ACCT, attention: [] }]);
    await expect(paymentApi(auth(), BASE).balance(ACCT)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('balance is exact usd_micros when present, else whole cents', async () => {
    const balance = { cere_planck: '1', usd_cents: 928, usd_micros: 9_278_811, direct_planck: '0' };
    respond([200, { account: ACCT, balance, attention: [] }]);
    expect(await paymentApi(auth(), BASE).balance(ACCT)).toBe(9.278811);
    expect(balanceUsd({ balance } as Account)).toBe(9.278811);
    expect(balanceUsd({} as Account)).toBeNull();
  });

  it('prices are public: no token sent; a missing route is null, a 503 an error', async () => {
    const prices = {
      cluster_id: '0xc1',
      read_at: '2026-12-02T12:00:00Z',
      cpu_usd_per_unit: '0.000005',
      ram_usd_per_unit: '0.0000001',
      gpu_usd_per_unit: '0.00001',
    };
    respond([200, prices]);
    expect(await paymentApi(auth(), BASE).prices()).toEqual(prices);
    expect(seen[0]).toMatchObject({ url: `${BASE}/v1/prices`, auth: null });
    respond([404, { message: 'Not Found' }]);
    expect(await paymentApi(auth(), BASE).prices()).toBeNull();
    respond([503, { error: { code: 'unavailable', message: 'prices are not readable from the chain yet' } }]);
    await expect(paymentApi(auth(), BASE).prices()).rejects.toMatchObject({ status: 503 });
  });

  it('plans: public and "Talk to us" plans, no token; an older service without custom has none', async () => {
    const custom = [{ id: 'custom', name: 'Custom', contact: 'team@example.com' }];
    const trials = { signup_cents: 100, card_cents: 2000 };
    respond([200, { plans: [], custom, trials }]);
    expect(await paymentApi(auth(), BASE).plans()).toEqual({ plans: [], custom, trials });
    expect(seen[0]).toMatchObject({ url: `${BASE}/v1/plans`, auth: null });
    respond([200, { plans: [] }]);
    expect(await paymentApi(auth(), BASE).plans()).toMatchObject({ custom: [] });
  });

  it('pages payments by the opaque cursor until it is null, and stops at the cap', async () => {
    respond(
      [200, { payments: [pay({ id: 'a' }), pay({ id: 'b' })], next_cursor: 'c/1+' }],
      [200, { payments: [pay({ id: 'c' })], next_cursor: null }],
    );
    const got = await paymentApi(auth(), BASE).payments(ACCT);
    expect(got.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(seen.map((s) => s.url)).toEqual([
      `${BASE}/v1/accounts/${ACCT}/payments`,
      `${BASE}/v1/accounts/${ACCT}/payments?cursor=c%2F1%2B`,
    ]);

    respond([200, { payments: [pay({ id: 'a' }), pay({ id: 'b' })], next_cursor: 'more' }]);
    expect((await paymentApi(auth(), BASE).payments(ACCT, 2)).length).toBe(2);
    expect(seen).toHaveLength(1);
  });

  it("top-up sends integer cents, new_card only when asked, and the caller's key", async () => {
    respond([200, pay({})], [200, pay({})]);
    const api = paymentApi(auth(), BASE);
    await api.topUp(ACCT, toCents(25), false, 'k1');
    await api.topUp(ACCT, toCents(19.99), true, 'k2');
    expect(seen.map((s) => [s.method, s.url, s.key, s.body])).toEqual([
      ['POST', `${BASE}/v1/accounts/${ACCT}/topups`, 'k1', { amount_cents: 2500 }],
      ['POST', `${BASE}/v1/accounts/${ACCT}/topups`, 'k2', { amount_cents: 1999, new_card: true }],
    ]);
  });

  it('register, card, and auto top-up on and off', async () => {
    respond([200, {}], [200, { checkout_url: 'https://checkout.stripe.test/s' }], [200, {}], [200, {}]);
    const api = paymentApi(auth(), BASE);
    await api.register(ACCT, '2026-11', 'dev@example.test');
    expect(await api.saveCard(ACCT)).toBe('https://checkout.stripe.test/s');
    await api.setAutoTopUp(ACCT, 1000, 2000);
    await api.disableAutoTopUp(ACCT);
    expect(seen.map((s) => [s.method, s.url.replace(BASE, ''), s.body])).toEqual([
      ['POST', `/v1/accounts/${ACCT}/register`, { terms_version: '2026-11', email: 'dev@example.test' }],
      ['POST', `/v1/accounts/${ACCT}/card`, null],
      ['PATCH', `/v1/accounts/${ACCT}`, { auto_topup: { threshold_cents: 1000, amount_cents: 2000 } }],
      ['PATCH', `/v1/accounts/${ACCT}`, { auto_topup: null }],
    ]);
    expect(seen[0].key && seen[1].key).toBeTruthy(); // register and card carry a key
  });

  it('toCents rounds typed dollars to whole cents', () => {
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(1000)).toBe(100000);
  });
});

describe('registering the account', () => {
  const A = 'ab'.repeat(32);
  const settled = { settled: true, error: null, data: null };

  it('registers once its own profile has loaded and is not registered', () => {
    expect(shouldRegister(settled, A, '2026-11', null)).toBe(true);
  });

  it('never before the first load ends: an unloaded profile is null too', () => {
    expect(shouldRegister({ ...settled, settled: false }, A, '2026-11', null)).toBe(false);
  });

  it('not when registered, failed, already done, or without terms or account', () => {
    expect(shouldRegister({ ...settled, data: { account: A } }, A, '2026-11', null)).toBe(false);
    expect(shouldRegister({ ...settled, error: 'down' }, A, '2026-11', null)).toBe(false);
    expect(shouldRegister(settled, A, '2026-11', A)).toBe(false);
    expect(shouldRegister(settled, A, undefined, null)).toBe(false);
    expect(shouldRegister(settled, null, '2026-11', null)).toBe(false);
  });
});

describe('back from Replace card', () => {
  const visa: CardSummary = { brand: 'visa', last4: '4242', exp_month: 4, exp_year: 2030 };
  const amex: CardSummary = { brand: 'amex', last4: '0005', exp_month: 1, exp_year: 2031 };

  it('says "saving" until the profile shows a different card, then "updated"', () => {
    const before = cardSignature(visa);
    expect(cardReturnStatus(before, undefined, false)).toBe('saving'); // profile loading
    expect(cardReturnStatus(before, visa, false)).toBe('saving'); // webhook not in yet
    expect(cardReturnStatus(before, amex, false)).toBe('updated');
    expect(cardReturnStatus(before, amex, true)).toBe('updated');
  });

  it('says "slow" when the poll ended with no change', () => {
    expect(cardReturnStatus(cardSignature(visa), visa, true)).toBe('slow');
    expect(cardReturnStatus(cardSignature(null), null, true)).toBe('slow');
  });

  it('treats a first card (none before) as the change', () => {
    expect(cardReturnStatus(cardSignature(null), null, false)).toBe('saving');
    expect(cardReturnStatus(cardSignature(null), visa, false)).toBe('updated');
  });

  it('with nothing stashed, any card counts as the new one', () => {
    expect(cardReturnStatus(null, visa, false)).toBe('updated');
    expect(cardReturnStatus(null, null, true)).toBe('slow');
  });

  it('sees a new expiry on the same card number as a change', () => {
    expect(cardReturnStatus(cardSignature(visa), { ...visa, exp_year: 2032 }, false)).toBe('updated');
  });
});

describe('top-up failures', () => {
  it('never calls a charge failed when it may have gone through', () => {
    expect(isUnconfirmed(new ApiError(0, 'The service did not respond.'))).toBe(true);
    expect(isUnconfirmed(new ApiError(502, 'bad gateway'))).toBe(true);
    expect(isUnconfirmed(new ApiError(500, 'oops'))).toBe(true);
    expect(isUnconfirmed(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('treats a 4xx as a definite answer', () => {
    expect(isUnconfirmed(new ApiError(402, 'card declined', 'card_declined'))).toBe(false);
    expect(isUnconfirmed(new ApiError(400, 'amount too large'))).toBe(false);
    expect(isUnconfirmed(new ApiError(409, 'idempotency conflict'))).toBe(false);
  });
});

describe('topupNote', () => {
  it('names the month’s one top-up, or counts several, and ignores the rest', () => {
    const dec = (over: Partial<Payment>) => pay({ created_at: '2026-12-01T09:12:00Z', ...over });
    expect(topupNote([dec({})], '2026-12')).toBe('Card top-up, Dec 1');
    expect(topupNote([dec({ kind: 'topup_auto' })], '2026-12')).toBe('Auto top-up, Dec 1');
    expect(topupNote([dec({}), dec({ kind: 'topup_checkout', created_at: '2026-12-09T00:00:00Z' })], '2026-12')).toBe(
      '2 top-ups, last Dec 9',
    );
    expect(
      topupNote(
        [
          dec({ status: 'failed' }),
          dec({ kind: 'plan_fee' }),
          dec({ kind: 'credit' }),
          dec({ created_at: '2026-11-30T23:00:00Z' }),
        ],
        '2026-12',
      ),
    ).toBeNull();
    expect(topupNote(null, '2026-12')).toBeNull();
  });
});

describe('top-up landing', () => {
  const t = (over = {}) => ({ cents: 500, base: 0, phase: 'adding' as const, ...over });
  it('takes the first balance read as the base', () => {
    expect(topUpProgress(t({ base: null }), 1200)).toEqual(t({ base: 1200 }));
  });
  it('stays adding until the balance rises by the amount', () => {
    expect(topUpProgress(t(), 0).phase).toBe('adding');
    expect(topUpProgress(t(), 499).phase).toBe('adding');
    expect(topUpProgress(t(), 500).phase).toBe('added');
    expect(topUpProgress(t({ base: 300 }), 700).phase).toBe('adding');
    expect(topUpProgress(t({ base: 300 }), 800).phase).toBe('added');
  });
  it('counts any rise when the amount is unknown, and still lands after a slow notice', () => {
    expect(topUpProgress(t({ cents: 0 }), 1).phase).toBe('added');
    expect(topUpProgress(t({ phase: 'slow' }), 500).phase).toBe('added');
  });
  it('words the states plainly', () => {
    expect(topUpAdding(500)).toBe('Adding $5.00…');
    expect(topUpBanner(t())).toBe('$5.00 paid — adding to your balance…');
    expect(topUpBanner(t({ phase: 'added' }))).toBe('$5.00 added.');
    expect(topUpBanner(t({ phase: 'slow' }))).toBe('Still adding $5.00 — refresh in a few minutes.');
  });
});

describe('resourceState', () => {
  it('first load of a key is loading and unsettled', () => {
    expect(resourceState(true, true, null, 'a|')).toEqual({ settled: false, loading: true });
    expect(resourceState(true, true, 'a|x', 'a|')).toEqual({ settled: false, loading: true });
  });
  it('a background refetch keeps the previous value: settled, not loading', () => {
    expect(resourceState(true, true, 'a|', 'a|')).toEqual({ settled: true, loading: false });
  });
  it('idle after load is settled; no account is never settled', () => {
    expect(resourceState(false, true, 'a|', 'a|')).toEqual({ settled: true, loading: false });
    expect(resourceState(false, false, 'null|', 'null|').settled).toBe(false);
  });
});

describe('plan checkout mark', () => {
  // A plain node environment has no sessionStorage: a small one for this test.
  const store = new Map<string, string>();
  const g = globalThis as { sessionStorage?: unknown };
  const before = g.sessionStorage;
  beforeEach(() => {
    store.clear();
    g.sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });
  afterEach(() => {
    g.sessionStorage = before;
  });

  it('keeps the plan’s id and name, and is read once', () => {
    savePlanCheckout({ id: 'pro', name: 'Pro' });
    expect(readPlanCheckout()).toEqual({ id: 'pro', name: 'Pro' });
    expect(readPlanCheckout()).toBeNull();
  });
  it('an old or broken mark reads as none', () => {
    store.set('dc-billing:checkout-plan', 'Pro');
    expect(readPlanCheckout()).toBeNull();
    store.set('dc-billing:checkout-plan', '{"name":"Pro"}');
    expect(readPlanCheckout()).toBeNull();
  });
  it('a top-up started after a plan Checkout given up is not read as the plan’s fee, nor the other way', () => {
    savePlanCheckout({ id: 'pro', name: 'Pro' });
    saveCheckoutAmount(25);
    expect(readPlanCheckout()).toBeNull();
    expect(readCheckoutAmount()).toBe(25);
    saveCheckoutAmount(25);
    savePlanCheckout({ id: 'team', name: 'Team' });
    expect(readCheckoutAmount()).toBeNull();
    expect(readPlanCheckout()).toEqual({ id: 'team', name: 'Team' });
  });
});

describe('accountLoadError', () => {
  it('says what failed by its status, never the service’s text', () => {
    const generic = 'Your billing couldn’t be loaded right now. Try again in a minute.';
    expect(accountLoadError(new ApiError(401, 'jwt: token is expired', 'unauthorized'))).toBe(
      'Your session has expired. Sign in again to see your billing.',
    );
    expect(accountLoadError(new ApiError(403, 'no', 'forbidden'))).toMatch(/Sign in again/);
    expect(accountLoadError(new ApiError(500, 'pq: connection refused', 'internal'))).toBe(generic);
    expect(accountLoadError(new TypeError('Failed to fetch'))).toBe(generic);
    expect(accountLoadError('boom')).toBe(generic);
  });
});
