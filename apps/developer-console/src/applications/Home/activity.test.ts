import { describe, expect, it } from 'vitest';

import {
  barTime,
  computeSource,
  countInRange,
  countWords,
  coveredFrom,
  delta,
  deltaText,
  deltaTone,
  sumSteps,
  usageSource,
} from './activity';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-15T12:00:00Z');

describe('delta', () => {
  it('is unknown without a previous period', () => {
    expect(delta(5, null)).toBeNull();
  });

  it('says new or none when there was nothing before', () => {
    expect(delta(3, 0)).toEqual({ kind: 'new' });
    expect(delta(0, 0)).toEqual({ kind: 'none' });
  });

  it('is the change in percent, either way', () => {
    expect(delta(150, 100)).toEqual({ kind: 'up', pct: 50 });
    expect(delta(75, 100)).toEqual({ kind: 'down', pct: 25 });
    expect(delta(100, 100)).toEqual({ kind: 'flat' });
  });
});

describe('deltaText and deltaTone', () => {
  it('writes arrows and rounds big changes', () => {
    expect(deltaText({ kind: 'up', pct: 12.4 })).toBe('▲ 12%');
    expect(deltaText({ kind: 'down', pct: 3.44 })).toBe('▼ 3.4%');
    expect(deltaText({ kind: 'up', pct: 2 })).toBe('▲ 2%');
    expect(deltaText({ kind: 'flat' })).toBe('0%');
    expect(deltaText({ kind: 'new' })).toBe('New');
  });

  it('colours a rise by what it means', () => {
    expect(deltaTone({ kind: 'up', pct: 5 }, 'good')).toBe('good');
    expect(deltaTone({ kind: 'up', pct: 5 }, 'bad')).toBe('bad');
    expect(deltaTone({ kind: 'down', pct: 5 }, 'bad')).toBe('good');
    expect(deltaTone({ kind: 'new' }, 'bad')).toBe('bad');
    expect(deltaTone({ kind: 'up', pct: 5 }, 'neutral')).toBe('neutral');
    expect(deltaTone({ kind: 'flat' }, 'good')).toBe('neutral');
  });
});

describe('countInRange', () => {
  it('counts the range per hour over a day, and the day before', () => {
    const c = countInRange(
      [NOW - 30 * 60_000, NOW - 90 * 60_000, NOW - 23.5 * HOUR, NOW - 30 * HOUR, NOW - 3 * DAY],
      '24h',
      NOW,
    );
    expect(c.total).toBe(3);
    expect(c.previous).toBe(1);
    expect(c.bars).toHaveLength(24);
    expect(c.bars[23]).toBe(1);
    expect(c.bars[22]).toBe(1);
    expect(c.bars[0]).toBe(1);
    expect(c.barStartsMs[0]).toBe(NOW - DAY);
    expect(c.partial).toBe(false);
  });

  it('bars per day over 7 and 30 days', () => {
    expect(countInRange([], '7d', NOW).bars).toHaveLength(7);
    expect(countInRange([], '30d', NOW).bars).toHaveLength(30);
    const c = countInRange([NOW - 2 * HOUR, NOW - 6.5 * DAY], '7d', NOW);
    expect(c.bars[6]).toBe(1);
    expect(c.bars[0]).toBe(1);
  });

  it('counts a moment exactly at now, not one in the future', () => {
    expect(countInRange([NOW, NOW + 1], '24h', NOW).total).toBe(1);
  });

  it('has no previous period when the read stops inside it, and a floor when it stops inside the range', () => {
    const inPrev = countInRange([NOW - HOUR], '24h', NOW, NOW - 30 * HOUR);
    expect(inPrev.previous).toBeNull();
    expect(inPrev.partial).toBe(false);
    const inRange = countInRange([NOW - HOUR], '24h', NOW, NOW - 2 * HOUR);
    expect(inRange.partial).toBe(true);
    expect(inRange.previous).toBeNull();
  });
});

describe('coveredFrom', () => {
  it('is everything unless cut short, then the oldest read', () => {
    expect(coveredFrom([1, 2], false)).toBeNull();
    expect(coveredFrom([5, 2, 9], true)).toBe(2);
    expect(coveredFrom([], true)).toBe(Infinity);
  });
});

describe('sumSteps', () => {
  it('adds the models bar by bar', () => {
    const w = { fromMs: 0, toMs: 3 * HOUR, barMs: HOUR };
    const series = [
      {
        labels: { model: 'b/glm/1' },
        points: [
          [HOUR, 2],
          [2 * HOUR, 3],
        ] as Array<[number, number]>,
      },
      { labels: { model: 'qwen' }, points: [[3 * HOUR, 4]] as Array<[number, number]> },
    ];
    expect(sumSteps(series, w)).toEqual({ values: [2, 3, 4], barStartsMs: [0, HOUR, 2 * HOUR] });
  });
});

describe('usageSource and computeSource', () => {
  const ready = { kind: 'ready', data: {} as never, refreshing: false } as const;

  it('waits on the wallet, says why there is none, or hands the read on', () => {
    expect(usageSource({ key: null, down: { kind: 'unavailable' }, signIn: () => {} }, ready).kind).toBe('signin');
    expect(usageSource({ key: null, down: { kind: 'loading' } }, ready).kind).toBe('loading');
    expect(usageSource({ key: null, down: { kind: 'unavailable', message: 'Not here' } }, ready)).toEqual({
      kind: 'nodata',
      why: 'Not here',
    });
    expect(usageSource({ key: 'k', down: null }, { kind: 'unavailable' }).kind).toBe('nodata');
    expect(usageSource({ key: 'k', down: null }, { kind: 'loading' }).kind).toBe('loading');
    expect(usageSource({ key: 'k', down: null }, ready).kind).toBe('ready');
  });

  it('maps the compute status and the poll', () => {
    expect(computeSource('needs-signing', { data: undefined, error: null }).kind).toBe('signin');
    expect(computeSource('not-configured', { data: undefined, error: null }).kind).toBe('nodata');
    expect(computeSource('ready', { data: undefined, error: null }).kind).toBe('loading');
    expect(computeSource('ready', { data: undefined, error: 'boom' }).kind).toBe('nodata');
    expect(computeSource('ready', { data: [1], error: 'boom' })).toEqual({ kind: 'ready', data: [1] });
  });
});

describe('countWords and barTime', () => {
  it('formats counts', () => {
    expect(countWords(7)).toBe('7');
    expect(countWords(1204)).toBe('1,204');
    expect(countWords(12_340)).toBe('12.3k');
    expect(countWords(4_100_000)).toBe('4.1M');
  });

  it('names a bar from start to end', () => {
    expect(barTime(NOW, HOUR)).toMatch(/^Dec 15, \d\d:00 – Dec 15, \d\d:00$/);
  });
});
