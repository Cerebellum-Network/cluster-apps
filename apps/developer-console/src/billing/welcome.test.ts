import { describe, expect, it } from 'vitest';

import type { Prices } from './api';
import type { Plan } from './plans';
import { includedUse } from './plans';
import {
  clusterStats,
  compareRows,
  docsHref,
  feeAmount,
  filterModels,
  formatBytes,
  sandboxLimit,
  heroNote,
  inferenceFrom,
  planRows,
  servicePrices,
} from './welcome';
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

describe('compareRows', () => {
  it('lines up what each plan sets, an unset limit as no limit', () => {
    expect(compareRows([free, pro])).toEqual([
      { label: 'Monthly fee', values: ['$0 a month', '$50 a month'] },
      { label: 'Included use', values: ['None', '$10 a month'] },
      { label: 'Model requests at once', values: ['8', '20'] },
      { label: 'Storage', values: ['50 GB', '500 GB'] },
      { label: 'Delivery', values: ['No limit', '500 GB a month'] },
    ]);
  });
  it('states a per-model cap and the sandbox size', () => {
    const p: Plan = {
      ...pro,
      limits: { inference: { models: { '*': { maxInFlight: 4 } } }, sandbox_vcpu: 2, sandbox_ram_gib: 4 },
    };
    const rows = compareRows([p, { ...pro, limits: { inference_max_in_flight: 20, sandbox_vcpu: 0.5 } }]);
    expect(rows.find((r) => r.label === 'Model requests at once')?.values).toEqual(['4 per model', '20']);
    expect(rows.find((r) => r.label === 'Sandbox size')?.values).toEqual(['2 vCPU · 4 GiB', '0.5 vCPU']);
    expect(rows.map((r) => r.label)).not.toContain('Storage');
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
    expect(heroNote([free], { signup_cents: 0, card_cents: 1000 })).toBe(
      'Free has no monthly fee. Add a card and get $10 to try; you sign in with a passkey.',
    );
  });
  it('follows the Free plan card when both a signup and a card trial are given', () => {
    const trials = { signup_cents: 500, card_cents: 2000, full_cents: 2200 };
    expect(heroNote([free], trials)).toContain('$5 to start, $22 with a card');
    expect(planRows(free, trials)[0].value).toBe('$5 to start, $22 with a card');
    expect(heroNote([free], { signup_cents: 500, card_cents: 0 })).toContain('Get $5 to try');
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

describe('clusterStats', () => {
  const full = { models_available: 6, storage_free_bytes: 268e12, nodes: 50, cache_nodes: 2, missing: [] };
  it('states the four figures in the board order', () => {
    expect(clusterStats(full)).toEqual([
      { value: '6', label: 'models available' },
      { value: '268 TB', label: 'storage free now' },
      { value: '50', label: 'nodes in the cluster' },
      { value: '2', label: 'cache nodes for delivery' },
    ]);
  });
  it('hides a missing figure, never shows it as 0', () => {
    expect(clusterStats({ ...full, nodes: 0, missing: ['nodes'] }).map((s) => s.label)).not.toContain(
      'nodes in the cluster',
    );
    expect(clusterStats({ models_available: 6 }).length).toBe(1);
    expect(clusterStats(null)).toEqual([]);
  });
  it('formats bytes as TB or GB', () => {
    expect(formatBytes(268e12)).toBe('268 TB');
    expect(formatBytes(1.54e12)).toBe('1.5 TB');
    expect(formatBytes(850e9)).toBe('850 GB');
  });
});

describe('docsHref', () => {
  it('joins the docs site and a page; null without a docs site', () => {
    expect(docsHref('https://docs.example/', '/storage/')).toBe('https://docs.example/storage/');
    expect(docsHref(undefined, '/storage/')).toBeNull();
  });
});
