// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usageFixture } from '~/applications/Inference/pages/usage/usageFixture';
import type { UnitPrices } from '~/billing/usage';
import type { Sandbox } from '~/compute/types';
import { activityCharts, type Source } from './activity';
import { Activity, moneyTick } from './ActivityCharts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const NOW = usageFixture.window.nowMs;
const iso = (ms: number) => new Date(ms).toISOString();
const sb = (created: number, exit_kind: string | null = null, ended: number | null = null) =>
  ({
    id: `sb-${created}`,
    status: ended == null ? 'running' : 'terminated',
    created_at: iso(created),
    started_at: iso(created),
    ended_at: ended == null ? null : iso(ended),
    exit_kind,
    resources: { cpu: 1, memory: 1024 },
  }) as unknown as Sandbox;

const ready = <T,>(data: T): Source<T> => ({ kind: 'ready', data });
const PRICES: UnitPrices = { cpu: 0.001, ram: 0.001, gpu: 0.01 };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const base = {
  range: '24h' as const,
  nowMs: NOW,
  usage: ready(usageFixture),
  prices: ready(PRICES),
  sandboxes: ready({ items: [] as Sandbox[], truncated: false }),
};

describe('activityCharts', () => {
  it('draws every chart on the same grid', () => {
    const c = activityCharts(base);
    expect(c.spend.endsMs).toHaveLength(24);
    expect(c.requests.endsMs).toEqual(c.spend.endsMs);
    expect(c.sandboxes.endsMs).toEqual(c.spend.endsMs);
    for (const chart of [c.spend, c.requests, c.sandboxes])
      for (const l of chart.lines) expect(l.data).toHaveLength(24);
  });

  it('spend: models at the GPU price and sandboxes at their size, with the total in the header', () => {
    // One 1 vCPU / 1 GiB sandbox for the last hour: 3600 s × $0.002.
    const items = [sb(NOW - HOUR, 'terminated', NOW)];
    const { spend } = activityCharts({ ...base, sandboxes: ready({ items, truncated: false }) });
    const [models, sandboxes] = spend.lines;
    expect(models).toMatchObject({ key: 'models', label: 'Inference', total: 415.7 * 0.01, value: '$4.16' });
    // Each 15-minute bar of GPU units summed into its hour, at the price.
    const gpuSteps = usageFixture.gpuSteps.flatMap((s) => s.points.map(([, v]) => v));
    expect(sum(models.data)).toBeCloseTo(sum(gpuSteps) * 0.01);
    expect(sandboxes).toMatchObject({ key: 'sandboxes', label: 'Sandboxes', value: '$7.20' });
    expect(sandboxes.data[23]).toBeCloseTo(7.2);
    expect(spend.headline).toBe('$11.36');
    expect(spend.notes[0]).toMatch(/requested size/);
  });

  it('spend: draws what it can and names what it can’t', () => {
    const { spend } = activityCharts({ ...base, sandboxes: { kind: 'nodata', why: 'Not here' } });
    expect(spend.lines.map((l) => l.key)).toEqual(['models']);
    expect(spend.labels).toMatchObject([{ key: 'sandboxes', value: null, why: { kind: 'nodata' } }]);
    expect(spend.headline).toBeNull();
    const none = activityCharts({ ...base, prices: { kind: 'loading' } }).spend;
    expect(none.lines).toEqual([]);
    expect(none.state).toEqual({ kind: 'loading' });
  });

  it('spend: a cut-short sandbox list is a floor', () => {
    const items = [sb(NOW - HOUR, 'terminated', NOW)];
    const { spend } = activityCharts({ ...base, range: '7d', sandboxes: ready({ items, truncated: true }) });
    expect(spend.lines[1].value).toBe('$7.20+');
    expect(spend.headline).toMatch(/\+$/);
    expect(spend.notes).toContain('Only your latest 1 sandboxes are read.');
  });

  it('requests: one line against the previous period, 429s as a total only', () => {
    const { requests } = activityCharts(base);
    expect(requests.lines).toHaveLength(1);
    expect(requests.lines[0]).toMatchObject({ value: '1,936', delta: { kind: 'up' }, upIs: 'good' });
    const stepsTotal = sum(usageFixture.requestSteps.flatMap((s) => s.points.map(([, v]) => v)));
    expect(sum(requests.lines[0].data)).toBe(stepsTotal);
    // 41 refused now, none before; read for the range only, so not drawn.
    expect(requests.labels).toMatchObject([{ key: 'refused', value: '41', delta: { kind: 'new' }, upIs: 'bad' }]);
  });

  it('requests: does not compare 30 days with the 30 before, which the meters no longer keep', () => {
    const { requests } = activityCharts({ ...base, range: '30d' });
    expect(requests.lines[0].delta).toBeNull();
    expect(requests.labels[0].delta).toBeNull();
    expect(requests.notes).toEqual(['The previous 30 days aren’t kept to compare with.']);
  });

  it('sandboxes: started and failed per point, against the window before', () => {
    const items = [
      sb(NOW - HOUR, 'oom', NOW - HOUR / 2),
      sb(NOW - 2 * HOUR),
      sb(NOW - 30 * HOUR, 'terminated', NOW - 29 * HOUR),
    ];
    const { sandboxes } = activityCharts({ ...base, sandboxes: ready({ items, truncated: false }) });
    const [started, failed] = sandboxes.lines;
    expect(started).toMatchObject({ value: '2', delta: { kind: 'up', pct: 100 }, upIs: 'neutral' });
    // A point holds (end − 1 h, end]: an hour ago is the end of the one before last.
    expect(started.data[21]).toBe(1);
    expect(started.data[22]).toBe(1);
    expect(failed).toMatchObject({ value: '1', delta: { kind: 'new' }, upIs: 'bad' });
    expect(failed.data[23]).toBe(1);
  });

  it('sandboxes: a cut-short list is a floor, without a change', () => {
    const items = [sb(NOW - HOUR), sb(NOW - 2 * HOUR)];
    const { sandboxes } = activityCharts({ ...base, range: '7d', sandboxes: ready({ items, truncated: true }) });
    expect(sandboxes.lines[0]).toMatchObject({ value: '2+', delta: null });
    expect(sandboxes.notes).toEqual(['Only your latest 2 sandboxes are read.']);
  });

  it('keeps every chart when nothing can be read', () => {
    const c = activityCharts({
      ...base,
      usage: { kind: 'signin' },
      prices: { kind: 'loading' },
      sandboxes: { kind: 'nodata', why: 'Not here' },
    });
    expect([c.spend.state?.kind, c.requests.state?.kind, c.sandboxes.state?.kind]).toEqual([
      'loading',
      'signin',
      'nodata',
    ]);
  });
});

describe('moneyTick', () => {
  it('keeps small amounts apart and shortens big ones', () => {
    expect([0, 0.005, 0.015, 1.5, 120, 12_000].map(moneyTick)).toEqual([
      '$0',
      '$0.005',
      '$0.015',
      '$1.5',
      '$120',
      '$12k',
    ]);
  });
});

describe('Activity', () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('draws three charts with their figures and states, and switches the range', () => {
    const onRange = vi.fn();
    const charts = activityCharts({
      ...base,
      sandboxes: { kind: 'nodata', why: 'Sandboxes aren’t available on this network yet.' },
    });
    act(() =>
      root.render(
        <MemoryRouter>
          <Activity range="24h" onRange={onRange} charts={charts} />
        </MemoryRouter>,
      ),
    );
    const chart = (label: string) => host.querySelector(`[role="group"][aria-label="${label}"]`)?.textContent ?? '';
    expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Activity',
      'Spend',
      'Model requests',
      'Sandboxes',
    ]);
    expect(chart('Model requests')).toContain('Requests1,936▲');
    expect(chart('Model requests')).toContain('Rate-limited (429), whole range41New');
    expect(chart('Spend')).toContain('Inference$4.16');
    expect(chart('Spend')).toContain('SandboxesNo data');
    expect(chart('Spend')).toContain('Per hour, estimate');
    expect(chart('Sandboxes')).toContain('Sandboxes aren’t available on this network yet.');
    const week = [...host.querySelectorAll('button')].find((b) => b.textContent === '7 days')!;
    act(() => week.click());
    expect(onRange).toHaveBeenCalledWith('7d');
  });

  it('says so when nothing happened in the range', () => {
    const charts = activityCharts({ ...base, usage: { kind: 'nodata', why: 'x' } });
    act(() =>
      root.render(
        <MemoryRouter>
          <Activity range="24h" onRange={() => {}} charts={charts} />
        </MemoryRouter>,
      ),
    );
    const sandboxes = host.querySelector('[role="group"][aria-label="Sandboxes"]')?.textContent ?? '';
    expect(sandboxes).toContain('Nothing in this period.');
    expect(sandboxes).toContain('Started0');
  });
});
