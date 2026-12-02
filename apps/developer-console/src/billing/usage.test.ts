import { describe, it, expect } from 'vitest';

import type { UsageRecord } from '~/compute/types';
import type { ModelCard } from '~/inference/model';
import {
  METRICS_KEPT_MS,
  costOf,
  hours,
  meterUnit,
  monthOf,
  monthRead,
  monthSpan,
  priceInference,
  pricedUnits,
  sandboxTotals,
  usageText,
} from './usage';
import type { DirectionMeters } from './usage';
import type { Pricing } from './usage';
import { pricingByModel } from './useMonthUsage';

const DAY = 86_400_000;
const glm = { unit: 'token', inputCost: 0.0000005, outputCost: 0.000002 };

/** Meters for one direction: [model, amount, unit label] rows. */
function meters(rows: [string, number, string][]): DirectionMeters {
  const all = new Map<string, number>();
  const byUnit = new Map<string, Map<string, number>>();
  for (const [model, n, unit] of rows) {
    all.set(model, (all.get(model) ?? 0) + n);
    if (!byUnit.has(unit)) byUnit.set(unit, new Map());
    const u = byUnit.get(unit)!;
    u.set(model, (u.get(model) ?? 0) + n);
  }
  return { all, byUnit };
}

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
    const pricing = new Map<string, Pricing | undefined>([
      ['glm-5.3', glm],
      ['parakeet', { unit: 'second', inputCost: 0.0001 }],
    ]);
    const r = priceInference(
      meters([
        ['glm-5.3', 2_000_000, 'token'],
        ['parakeet', 600, 'second'],
        ['mystery', 10, 'unknown'],
      ]),
      meters([['glm-5.3', 500_000, 'token']]),
      pricing,
    );
    expect(r.models.map((m) => m.model)).toEqual(['glm-5.3', 'parakeet', 'mystery']);
    expect(r.usd).toBeCloseTo(2.06, 10);
    expect(r.unpriced).toEqual(['mystery']);
    expect(r.models[2]).toMatchObject({ unit: 'unit', input: 10, usd: null });
  });

  it('prices a model only on its use in its manifest’s unit', () => {
    const pricing = new Map<string, Pricing | undefined>([
      ['glm-5.3', glm],
      ['whisper', { unit: 'Second', inputCost: 0.0001 }],
    ]);
    const r = priceInference(
      meters([
        ['glm-5.3', 2_000_000, 'token'],
        ['glm-5.3', 40, 'unknown'],
        ['whisper', 600, 'token'],
      ]),
      meters([['glm-5.3', 500_000, 'token']]),
      pricing,
    );
    const glmRow = r.models.find((m) => m.model === 'glm-5.3')!;
    const whisperRow = r.models.find((m) => m.model === 'whisper')!;
    // glm: tokens priced, the 40 in another unit not.
    expect(glmRow).toMatchObject({ input: 2_000_000, output: 500_000, otherUnits: 40 });
    expect(glmRow.usd).toBeCloseTo(2, 10);
    // whisper is priced per second but metered in tokens: no price, not tokens × the per-second price.
    expect(whisperRow).toMatchObject({ input: 0, output: 0, otherUnits: 600, usd: null });
    expect(r.usd).toBeCloseTo(2, 10);
    expect(r.unpriced).toEqual(['glm-5.3', 'whisper']);
  });

  it('reads the meters in each unit a priced manifest names, lower-cased', () => {
    const pricing = new Map<string, Pricing | undefined>([
      ['a', glm],
      ['b', { unit: 'Second', inputCost: 1 }],
      ['c', { unit: 'image' }],
      ['d', undefined],
      ['e', { inputCost: 1 }],
    ]);
    expect(pricedUnits(pricing)).toEqual(['second', 'token', 'unknown']);
    expect(meterUnit(undefined)).toBe('unknown');
  });

  it('describes the use in the model’s unit', () => {
    expect(usageText({ model: 'glm', unit: 'token', input: 2_400_000, output: 310_000, otherUnits: 0, usd: 1 })).toBe(
      '2.4M tokens in · 310K out',
    );
    expect(usageText({ model: 'p', unit: 'second', input: 1200, output: 0, otherUnits: 0, usd: 1 })).toBe(
      '1.2K seconds',
    );
    expect(usageText({ model: 'p', unit: 'second', input: 1200, output: 0, otherUnits: 40, usd: 1 })).toBe(
      '1.2K seconds + 40 in other units',
    );
    expect(usageText({ model: 'p', unit: 'second', input: 0, output: 0, otherUnits: 600, usd: null })).toBe(
      '600 in other units',
    );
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
