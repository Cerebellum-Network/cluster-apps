import { describe, it, expect } from 'vitest';

import type { UsageRecord } from '~/compute/types';
import type { ModelCard } from '~/inference/model';
import {
  METRICS_KEPT_MS,
  hours,
  monthOf,
  monthRead,
  monthSpan,
  priceInference,
  priceSandboxes,
  sandboxTotals,
  unitPrices,
  usageText,
} from './usage';
import type { Pricing } from './usage';
import type { Prices } from './api';
import { pricingByModel, pricesPart } from './useMonthUsage';

const DAY = 86_400_000;
const glm = { unit: 'token', inputCost: 0.0000005, outputCost: 0.000002 };
/** The contract's example prices: USD per CPU-second, GiB-second, GPU unit. */
const PRICES: Prices = {
  cluster_id: '0xc1',
  read_at: '2026-12-02T12:00:00Z',
  cpu_usd_per_unit: '0.000005',
  ram_usd_per_unit: '0.0000001',
  gpu_usd_per_unit: '0.00001',
};
const unit = unitPrices(PRICES)!;
const map = (rows: [string, number][]) => new Map(rows);

describe('months (UTC, as statements count them)', () => {
  it('names the month and spans it', () => {
    expect(monthOf(Date.UTC(2026, 11, 2, 11, 40))).toBe('2026-12');
    expect(monthSpan('2026-12')).toEqual({ start: Date.UTC(2026, 11, 1), end: Date.UTC(2027, 0, 1) });
    expect(monthSpan('2026-02').end - monthSpan('2026-02').start).toBe(28 * DAY);
  });

  it('reads the open month up to now, a past month whole, a future month not at all', () => {
    const now = Date.UTC(2026, 11, 1, 12);
    expect(monthRead('2026-12', now)).toEqual({
      kind: 'read',
      at: now,
      windowMs: now - Date.UTC(2026, 11, 1),
      from: null,
    });
    expect(monthRead('2026-11', now)).toEqual({
      kind: 'read',
      at: Date.UTC(2026, 11, 1),
      windowMs: 30 * DAY,
      from: null,
    });
    expect(monthRead('2027-01', now)).toEqual({ kind: 'future' });
  });

  it('reads a month the meters keep only part of from the oldest kept use, and an older one not at all', () => {
    const now = Date.UTC(2026, 11, 2, 12);
    const kept = now - METRICS_KEPT_MS; // Nov 1, 12:00
    expect(monthRead('2026-11', now)).toEqual({
      kind: 'read',
      at: Date.UTC(2026, 11, 1),
      windowMs: Date.UTC(2026, 11, 1) - kept,
      from: kept,
    });
    expect(monthRead('2026-10', now)).toEqual({ kind: 'expired' });
  });
});

describe('unit prices (GET /v1/prices)', () => {
  it('reads the exact decimal strings as numbers', () => {
    expect(unit).toEqual({ cpu: 0.000005, ram: 0.0000001, gpu: 0.00001 });
  });

  it('refuses a price that isn’t one, rather than price at $0', () => {
    expect(unitPrices({ ...PRICES, gpu_usd_per_unit: '' })).toBeNull();
    expect(unitPrices({ ...PRICES, cpu_usd_per_unit: 'n/a' })).toBeNull();
    expect(unitPrices({ ...PRICES, ram_usd_per_unit: '-1' })).toBeNull();
    expect(unitPrices(null)).toBeNull();
  });

  it('is a dash while it loads, and says why when it can’t be had', () => {
    const base = { loading: false, reload: () => {} };
    expect(pricesPart({ ...base, data: null, error: null, settled: false, loading: true }).kind).toBe('loading');
    expect(pricesPart({ ...base, data: null, error: null, settled: true })).toMatchObject({
      kind: 'unavailable',
      message: 'The network’s prices aren’t available yet.',
    });
    expect(pricesPart({ ...base, data: null, error: 'not readable from the chain yet', settled: true })).toMatchObject({
      kind: 'error',
      detail: 'not readable from the chain yet',
    });
    expect(pricesPart({ ...base, data: PRICES, error: null, settled: true })).toMatchObject({
      kind: 'ready',
      data: unit,
    });
  });
});

describe('inference, as the chain charges it', () => {
  it('prices GPU units at the GPU price; tokens are only the label', () => {
    const r = priceInference(
      {
        input: map([['glm-5.3', 2_000_000]]),
        output: map([['glm-5.3', 500_000]]),
        gpu: map([['glm-5.3', 2000]]),
      },
      new Map<string, Pricing | undefined>([['glm-5.3', glm]]),
      unit,
    );
    expect(r.models).toEqual([
      { model: 'glm-5.3', unit: 'token', input: 2_000_000, output: 500_000, gpuUnits: 2000, usd: 2000 * 0.00001 },
    ]);
    expect(r.usd).toBeCloseTo(0.02, 12);
    expect(r.gpuUnits).toBe(2000);
  });

  it('sums the models dearest first; one with tokens and no GPU units costs $0, as the chain charges it', () => {
    const r = priceInference(
      {
        input: map([
          ['gemma', 25],
          ['mystery', 10],
          ['parakeet', 600],
        ]),
        output: map([['gemma', 8]]),
        gpu: map([
          ['gemma', 0.000078],
          ['parakeet', 3],
        ]),
      },
      new Map<string, Pricing | undefined>([['parakeet', { unit: 'second', inputCost: 0.005 }]]),
      unit,
    );
    expect(r.models.map((m) => m.model)).toEqual(['parakeet', 'gemma', 'mystery']);
    expect(r.models[2]).toMatchObject({ unit: 'unit', input: 10, gpuUnits: 0, usd: 0 });
    expect(r.usd).toBeCloseTo((3 + 0.000078) * 0.00001, 15);
  });

  it('a model metered only in GPU units still shows', () => {
    const r = priceInference({ input: map([]), output: map([]), gpu: map([['x', 5]]) }, new Map(), unit);
    expect(r.models).toEqual([{ model: 'x', unit: 'unit', input: 0, output: 0, gpuUnits: 5, usd: 5 * 0.00001 }]);
  });

  it('describes the use in the model’s unit', () => {
    const m = { model: 'glm', unit: 'token', input: 2_400_000, output: 310_000, gpuUnits: 1, usd: 1 };
    expect(usageText(m)).toBe('2.4M tokens in · 310K out');
    expect(usageText({ ...m, unit: 'second', input: 1200, output: 0 })).toBe('1.2K seconds');
  });

  it('finds a model’s manifest by the meters’ label and by its shown name', () => {
    const card = { id: '1338/glm-5.3/v1.0.0', name: 'GLM', pricing: glm } as unknown as ModelCard;
    const bare = { id: 'gemma', name: 'gemma', pricing: null } as unknown as ModelCard;
    const m = pricingByModel([card, bare]);
    expect(m.get('glm-5.3')).toBe(glm);
    expect(m.get('GLM')).toBe(glm);
    expect(m.has('gemma')).toBe(true);
    expect(m.get('gemma')).toBeUndefined();
  });
});

describe('sandboxes', () => {
  const rec = (period_start: string, billed_cpu_s: number, billed_ram_gib_s: number) =>
    ({ period_start, billed_cpu_s, billed_ram_gib_s }) as UsageRecord;

  it('sums the records that started in the month, as billed (CPU-seconds, GiB-seconds)', () => {
    const t = sandboxTotals(
      [
        rec('2026-12-01T00:00:00Z', 3600, 7200),
        rec('2026-12-02T10:00:00Z', 1800, 0),
        rec('2026-11-30T23:59:59Z', 99_999, 99_999),
        rec('2027-01-01T00:00:00Z', 99_999, 99_999),
      ],
      '2026-12',
    );
    expect(t).toEqual({ cpuSeconds: 5400, ramGibSeconds: 7200, partial: false });
  });

  it('prices billed CPU and RAM at the chain’s unit prices', () => {
    const p = priceSandboxes({ cpuSeconds: 5400, ramGibSeconds: 7200, partial: false }, unit);
    expect(p.cpu).toBeCloseTo(5400 * 0.000005, 12);
    expect(p.ram).toBeCloseTo(7200 * 0.0000001, 12);
    expect(p.usd).toBeCloseTo(0.027 + 0.00072, 12);
  });

  it('a cut-short read is a floor', () => {
    expect(sandboxTotals([], '2026-12', true).partial).toBe(true);
  });

  it('shows hours readably', () => {
    expect(hours(0)).toBe('0');
    expect(hours(0.004)).toBe('<0.01');
    expect(hours(0.154)).toBe('0.15');
    expect(hours(1234.5)).toBe('1,234.5');
  });
});

describe('priceInference without model-card pricing', () => {
  const unit = { cpu: 0, ram: 0, gpu: 2 } as ReturnType<typeof unitPrices> & object;
  const map = (e: [string, number][]) => new Map(e);
  it('a card without pricing still prices by gpu units', () => {
    const r = priceInference(
      { input: map([['m', 10]]), output: map([['m', 5]]), gpu: map([['m', 3]]) },
      pricingByModel([{ id: '1/m/1', name: 'm' } as ModelCard]),
      unit,
    );
    expect(r.usd).toBe(6);
    expect(r.models[0].unit).toBe('unit');
  });
  it('tokens but no gpu units: shown, $0, no throw', () => {
    const r = priceInference({ input: map([['m', 100]]), output: map([['m', 40]]), gpu: map([]) }, new Map(), unit);
    expect(r.usd).toBe(0);
    expect(r.models[0]).toMatchObject({ input: 100, output: 40, gpuUnits: 0, usd: 0 });
  });
});
