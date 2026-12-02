import { describe, it, expect } from 'vitest';

import type { UsageRecord } from '~/compute/types';
import type { ModelCard } from '~/inference/model';
import { costOf, hours, monthOf, monthRead, monthSpan, priceInference, sandboxTotals, usageText } from './usage';
import type { Pricing } from './usage';
import { pricingByModel } from './useMonthUsage';

const DAY = 86_400_000;
const glm = { unit: 'token', inputCost: 0.0000005, outputCost: 0.000002 };

describe('months (UTC, as statements count them)', () => {
  it('names the month and spans it', () => {
    expect(monthOf(Date.UTC(2026, 11, 2, 11, 40))).toBe('2026-12');
    expect(monthSpan('2026-12')).toEqual({ start: Date.UTC(2026, 11, 1), end: Date.UTC(2027, 0, 1) });
    expect(monthSpan('2026-02').end - monthSpan('2026-02').start).toBe(28 * DAY);
  });

  it('reads the open month up to now, a past month whole, a future month not at all', () => {
    const now = Date.UTC(2026, 11, 2, 12);
    expect(monthRead('2026-12', now)).toEqual({ at: now, windowMs: now - Date.UTC(2026, 11, 1) });
    expect(monthRead('2026-11', now)).toEqual({ at: Date.UTC(2026, 11, 1), windowMs: 30 * DAY });
    expect(monthRead('2027-01', now)).toBeNull();
  });
});

describe('inference cost', () => {
  it('prices input and output each at its own price', () => {
    expect(costOf(2_000_000, 500_000, glm)).toBeCloseTo(1 + 1, 10);
  });

  it('a single price prices every unit; no price is null, not $0', () => {
    expect(costOf(100, 20, { unit: 'second', inputCost: 0.01 })).toBeCloseTo(1.2, 10);
    expect(costOf(100, 0, { unit: 'image', outputCost: 0.05 })).toBeCloseTo(5, 10);
    expect(costOf(100, 20, undefined)).toBeNull();
    expect(costOf(100, 20, { unit: 'token' })).toBeNull();
  });

  it('sums the priced models, dearest first, and names the ones with no price', () => {
    const r = priceInference(
      new Map([
        ['glm-5.3', 2_000_000],
        ['parakeet', 600],
        ['mystery', 10],
      ]),
      new Map([['glm-5.3', 500_000]]),
      new Map<string, Pricing | undefined>([
        ['glm-5.3', glm],
        ['parakeet', { unit: 'second', inputCost: 0.0001 }],
      ]),
    );
    expect(r.models.map((m) => m.model)).toEqual(['glm-5.3', 'parakeet', 'mystery']);
    expect(r.usd).toBeCloseTo(2.06, 10);
    expect(r.unpriced).toEqual(['mystery']);
    expect(r.models[2]).toMatchObject({ unit: 'unit', usd: null });
  });

  it('describes the use in the model’s unit', () => {
    expect(usageText({ model: 'glm', unit: 'token', input: 2_400_000, output: 310_000, usd: 1 })).toBe(
      '2.4M tokens in · 310K out',
    );
    expect(usageText({ model: 'p', unit: 'second', input: 1200, output: 0, usd: 1 })).toBe('1.2K seconds');
  });

  it('finds a model’s price by the meters’ label and by its shown name', () => {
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

  it('sums the records that started in the month, as billed, in hours', () => {
    const t = sandboxTotals(
      [
        rec('2026-12-01T00:00:00Z', 3600, 7200),
        rec('2026-12-02T10:00:00Z', 1800, 0),
        rec('2026-11-30T23:59:59Z', 99_999, 99_999),
        rec('2027-01-01T00:00:00Z', 99_999, 99_999),
      ],
      '2026-12',
    );
    expect(t).toEqual({ cpuHours: 1.5, ramGibHours: 2, partial: false });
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
