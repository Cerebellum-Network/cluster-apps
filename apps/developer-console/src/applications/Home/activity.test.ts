import { describe, expect, it } from 'vitest';

import type { Sandbox } from '~/compute/types';
import {
  activityGrid,
  computeSource,
  countInRange,
  countInto,
  countWords,
  coveredFrom,
  delta,
  deltaText,
  deltaTone,
  pricesSource,
  sandboxSpend,
  sumInto,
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
  it('counts the range and the window before it', () => {
    const c = countInRange(
      [NOW - 30 * 60_000, NOW - 90 * 60_000, NOW - 23.5 * HOUR, NOW - 30 * HOUR, NOW - 3 * DAY],
      '24h',
      NOW,
    );
    expect(c).toEqual({ total: 3, previous: 1, partial: false });
    expect(countInRange([NOW - 2 * HOUR, NOW - 6.5 * DAY, NOW - 8 * DAY], '7d', NOW)).toMatchObject({
      total: 2,
      previous: 1,
    });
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

describe('activityGrid', () => {
  it('has a point per hour over a day and per 6 hours over a week or a month, keyed by their ends', () => {
    const day = activityGrid('24h', NOW);
    expect(day.endsMs).toHaveLength(24);
    expect(day.endsMs[0]).toBe(NOW - DAY + HOUR);
    expect(day.endsMs[23]).toBe(NOW);
    expect(activityGrid('7d', NOW).endsMs).toHaveLength(28);
    expect(activityGrid('30d', NOW).endsMs).toHaveLength(120);
  });

  it('ends at now, whole steps back from it', () => {
    const now = NOW + 20 * 60_000;
    const g = activityGrid('24h', now);
    expect(g.endsMs).toHaveLength(24);
    expect(g.endsMs[0]).toBe(now - DAY + HOUR);
    expect(g.endsMs[23]).toBe(now);
  });
});

describe('countInto and sumInto', () => {
  const g = activityGrid('24h', NOW);

  it('counts each moment into the point it falls in, and adds up to the range total', () => {
    const times = [NOW, NOW - 1, NOW - HOUR, NOW - HOUR - 1, NOW - DAY + 1, NOW - DAY, NOW + 1];
    const c = countInto(times, g);
    expect(c[23]).toBe(2);
    expect(c[22]).toBe(2);
    expect(c[0]).toBe(1);
    expect(c.reduce((a, b) => a + b, 0)).toBe(countInRange(times, '24h', NOW).total);
  });

  it('sums finer bars into the points, the open bar at now', () => {
    const q = 15 * 60_000;
    const ends = [NOW - DAY, NOW - HOUR + q, NOW - HOUR + 2 * q, NOW, NOW + q];
    const s = sumInto([100, 1, 2, 3, 4], ends, g);
    expect(s[23]).toBe(1 + 2 + 3 + 4);
    expect(s.reduce((a, b) => a + b, 0)).toBe(10);
  });
});

describe('sandboxSpend', () => {
  const g = activityGrid('24h', NOW);
  const prices = { cpu: 0.001, ram: 0.0005 };
  const sbx = (o: Partial<Sandbox>) =>
    ({ status: 'terminated', resources: { cpu: 2, memory: 2048 }, ended_at: null, ...o }) as Sandbox;

  it('prices each sandbox’s run time in each point at its size', () => {
    // 2 vCPU and 2 GiB: $0.003 a second; ran 30 minutes across the last two points.
    const s = sandboxSpend(
      [
        sbx({
          started_at: new Date(NOW - HOUR - 10 * 60_000).toISOString(),
          ended_at: new Date(NOW - HOUR + 20 * 60_000).toISOString(),
        }),
      ],
      g,
      prices,
    );
    expect(s[22]).toBeCloseTo(600 * 0.003);
    expect(s[23]).toBeCloseTo(1200 * 0.003);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1800 * 0.003);
  });

  it('runs a live sandbox to now, clips to the range, and skips one that never started', () => {
    const s = sandboxSpend(
      [
        sbx({ status: 'running', started_at: new Date(NOW - 30 * 60_000).toISOString() }),
        sbx({ started_at: new Date(NOW - 2 * DAY).toISOString(), ended_at: new Date(NOW - DAY + HOUR).toISOString() }),
        sbx({ status: 'failed', started_at: null, ended_at: new Date(NOW - HOUR).toISOString() }),
      ],
      g,
      prices,
    );
    expect(s[23]).toBeCloseTo(1800 * 0.003);
    expect(s[0]).toBeCloseTo(3600 * 0.003);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(5400 * 0.003);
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
    expect(sumSteps(series, w)).toEqual({ values: [2, 3, 4], endsMs: [HOUR, 2 * HOUR, 3 * HOUR] });
  });
});

describe('usageSource, computeSource and pricesSource', () => {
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

  it('passes the prices on, or says why there are none', () => {
    const p = { cpu: 1, ram: 2, gpu: 3 };
    expect(pricesSource({ kind: 'ready', data: p, at: 0 })).toEqual({ kind: 'ready', data: p });
    expect(pricesSource({ kind: 'loading' }).kind).toBe('loading');
    expect(pricesSource({ kind: 'unavailable', message: 'Not yet' })).toEqual({ kind: 'nodata', why: 'Not yet' });
  });
});

describe('countWords', () => {
  it('formats counts', () => {
    expect(countWords(7)).toBe('7');
    expect(countWords(1204)).toBe('1,204');
    expect(countWords(12_340)).toBe('12.3k');
    expect(countWords(4_100_000)).toBe('4.1M');
  });
});
