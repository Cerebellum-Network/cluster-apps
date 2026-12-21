import { describe, expect, it } from 'vitest';

import type { Plan } from './plans';
import { includedUse } from './plans';
import { feeAmount, planRows, planSummary, sandboxLimit } from './welcome';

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

describe('planSummary', () => {
  it('states requests at once and sandboxes, the limits met first', () => {
    expect(planSummary({ ...free, limits: { inference_max_in_flight: 2, sandbox_vcpu: 1, sandbox_ram_gib: 2 } })).toBe(
      '2 model requests at once · 1 vCPU, 2 GiB for sandboxes',
    );
  });
  it('falls back to storage when the plan sets no sandboxes', () => {
    expect(planSummary(pro)).toBe('20 model requests at once · 500 GB storage');
  });
  it('states a cap per model as such', () => {
    expect(
      planSummary({ ...free, limits: { inference: { models: { '*': { maxInFlight: 3 } } }, storage_gb: 5 } }),
    ).toBe('3 requests at once per model · 5 GB storage');
  });
  it('is null when the plan sets none of them', () => {
    expect(planSummary({ ...free, limits: { delivery_gb_month: 10 } })).toBeNull();
  });
});

describe('planRows', () => {
  it('lists only what the plan sets, in the board order', () => {
    expect(planRows(pro, null)).toEqual([
      { label: 'Included use', value: '$10 a month' },
      { label: 'Inference', value: '20 requests at once' },
      { label: 'Storage', value: '500 GB' },
      { label: 'Delivery', value: '500 GB a month' },
    ]);
  });
  it('has no Included use row on a free plan when the cluster gives no trial', () => {
    expect(planRows(free, { signup_cents: 0, card_cents: 0 }).map((r) => r.label)).toEqual(['Inference', 'Storage']);
  });
  it('states the trial credits on a free plan', () => {
    expect(planRows(free, { signup_cents: 0, card_cents: 1000 })[0]).toEqual({
      label: 'Included use',
      value: '$10 with a card',
    });
  });
  it('states a signup credit alone once', () => {
    expect(planRows(free, { signup_cents: 500, card_cents: 0 })[0].value).toBe('$5 once');
  });
  it('states the signup credit and the total with a card, using full_cents', () => {
    const value = (t: { signup_cents: number; card_cents: number; full_cents?: number }) => planRows(free, t)[0].value;
    expect(value({ signup_cents: 500, card_cents: 2000, full_cents: 2200 })).toBe('$5 to start, $22 with a card');
  });
  it('adds signup and card when full_cents is absent', () => {
    expect(planRows(free, { signup_cents: 500, card_cents: 2000 })[0].value).toBe('$5 to start, $25 with a card');
  });
});

describe('feeAmount', () => {
  it('formats whole dollars without cents', () => {
    expect(feeAmount(0)).toBe('$0');
    expect(feeAmount(5000)).toBe('$50');
    expect(feeAmount(1250)).toBe('$12.50');
  });
});

describe('includedUse', () => {
  const pay = (kind: string, reason: string, at: string, cents: number, status = 'succeeded') => ({
    kind,
    reason,
    status,
    amount_cents: cents,
    created_at: at,
  });
  it('sums the month’s succeeded included credits only', () => {
    expect(
      includedUse(
        [
          pay('credit', 'included', '2026-12-01T00:00:00Z', 1000),
          pay('credit', 'trial_card', '2026-12-02T00:00:00Z', 500),
          pay('credit', 'included', '2026-11-01T00:00:00Z', 1000),
          pay('credit', 'included', '2026-12-03T00:00:00Z', 700, 'failed'),
        ],
        '2026-12',
      ),
    ).toBe(10);
    expect(includedUse(null, '2026-12')).toBe(0);
  });
});

describe('sandboxes row', () => {
  it('states vCPU and GiB when the plan sets both', () => {
    expect(sandboxLimit({ sandbox_vcpu: 4, sandbox_ram_gib: 8 })).toBe('4 vCPU · 8 GiB');
    expect(sandboxLimit({ sandbox_vcpu: 0.5, sandbox_ram_gib: 2 })).toBe('0.5 vCPU · 2 GiB');
    expect(sandboxLimit({ sandbox_vcpu: 4 })).toBeNull();
    expect(sandboxLimit({})).toBeNull();
  });
  it('is the plan card row after Inference', () => {
    const p = { ...pro, limits: { ...pro.limits, sandbox_vcpu: 4, sandbox_ram_gib: 8 } };
    expect(planRows(p, null).map((r) => r.label)).toEqual([
      'Included use',
      'Inference',
      'Sandboxes',
      'Storage',
      'Delivery',
    ]);
  });
});
