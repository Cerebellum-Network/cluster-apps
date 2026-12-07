import { describe, expect, it } from 'vitest';

import type { Prices } from './api';
import type { Plan } from './plans';
import { includedUse } from './plans';
import { feeAmount, filterModels, heroNote, inferenceFrom, planRows, servicePrices } from './welcome';
import type { ModelCard } from '~/inference/model';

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

const card = (name: string, task: string, pricing?: ModelCard['pricing']): ModelCard =>
  ({ id: name, name, task, pricing: pricing ?? null }) as ModelCard;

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
      value: '$10.00 to try with your first card',
    });
  });
});

describe('feeAmount / heroNote', () => {
  it('formats whole dollars without cents', () => {
    expect(feeAmount(0)).toBe('$0');
    expect(feeAmount(5000)).toBe('$50');
    expect(feeAmount(1250)).toBe('$12.50');
  });
  it('never states a trial the cluster does not give', () => {
    expect(heroNote([free], { signup_cents: 0, card_cents: 0 })).toBe(
      'Free has no monthly fee. You sign in with a passkey.',
    );
    expect(heroNote([free], { signup_cents: 0, card_cents: 1000 })).toContain('get $10 to try');
  });
});

describe('servicePrices', () => {
  const p: Prices = {
    cluster_id: '0x1',
    read_at: '',
    cpu_usd_per_unit: '0.000005',
    ram_usd_per_unit: '0.0000001',
    gpu_usd_per_unit: '0.00001',
    storage_usd_per_mib_month: '0.000000009765625',
    transfer_usd_per_mib: '0.0000000048828125',
    put_usd_per_request: '0.0000001',
    get_usd_per_request: '0.00000005',
  };
  it('scales the chain prices to the units the cards state', () => {
    expect(servicePrices(p)).toEqual({
      sandboxPerVcpuHour: '$0.018',
      sandboxPerGibHour: '$0.00036',
      storagePerGbMonth: '$0.00001',
      deliveryPerGb: '$0.000005',
      readsPerMillion: '$0.05',
      writesPerMillion: '$0.10',
    });
  });
  it('gives nothing without prices', () => {
    expect(servicePrices(null)).toEqual({
      sandboxPerVcpuHour: null,
      sandboxPerGibHour: null,
      storagePerGbMonth: null,
      deliveryPerGb: null,
      readsPerMillion: null,
      writesPerMillion: null,
    });
    expect(servicePrices({ ...p, storage_usd_per_mib_month: undefined }).storagePerGbMonth).toBeNull();
  });
});

describe('models', () => {
  const cards = [
    card('glm-5.3', 'text-generation', { unit: 'token', inputCost: 0.00000028, outputCost: 0.0000014 }),
    card('parakeet-tdt', 'automatic-speech-recognition', {
      unit: 'token',
      inputCost: 0.00000042,
      outputCost: 0.00000042,
    }),
    card('eres2netv2-ens', 'speaker-embedding', { unit: 'request', inputCost: 0.000056 }),
  ];
  it('is the lowest per-token price, ignoring other units', () => {
    expect(inferenceFrom(cards)).toBe('$0.28');
    expect(inferenceFrom([cards[2]])).toBeNull();
  });
  it('filters by kind and name', () => {
    expect(filterModels(cards, 'chat', '').map((c) => c.name)).toEqual(['glm-5.3']);
    expect(filterModels(cards, 'speech', '').map((c) => c.name)).toEqual(['parakeet-tdt']);
    expect(filterModels(cards, 'speakers', '').map((c) => c.name)).toEqual(['eres2netv2-ens']);
    expect(filterModels(cards, 'all', ' PARA ').map((c) => c.name)).toEqual(['parakeet-tdt']);
  });
});

describe('model order', () => {
  it('lists models that can take a call first', () => {
    const c = (name: string, status: string) =>
      ({ ...card(name, 'text-generation'), capacity: { status } }) as unknown as ModelCard;
    expect(
      filterModels([c('a', 'unavailable'), c('b', 'available'), c('c', 'busy')], 'all', '').map((x) => x.name),
    ).toEqual(['b', 'c', 'a']);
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
