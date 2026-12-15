// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usageFixture } from '~/applications/Inference/pages/usage/usageFixture';
import type { EgressEntry, Sandbox } from '~/compute/types';
import { activityTiles, type ActivityTile, type Source } from './activity';
import { Activity } from './ActivityTiles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUR = 3_600_000;
const NOW = usageFixture.window.nowMs;
const iso = (ms: number) => new Date(ms).toISOString();
const sb = (created: number, exit_kind: string | null = null, ended: number | null = null) =>
  ({
    id: `sb-${created}`,
    created_at: iso(created),
    ended_at: ended == null ? null : iso(ended),
    exit_kind,
  }) as unknown as Sandbox;
const denied = (ts: number) => ({ ts: iso(ts), decision: 'denied', host: 'x.io', sandbox_id: null }) as EgressEntry;

const ready = <T,>(data: T): Source<T> => ({ kind: 'ready', data });
const byId = (t: { wide: ActivityTile[]; small: ActivityTile[] }) =>
  Object.fromEntries([...t.wide, ...t.small].map((x) => [x.id, x.body]));

const base = {
  range: '24h' as const,
  nowMs: NOW,
  usage: ready(usageFixture),
  spend: ready(12.5),
  gpuPrice: 0.01,
  sandboxes: ready({ items: [] as Sandbox[], truncated: false }),
  egress: ready({ items: [] as EgressEntry[], truncated: false }),
};

describe('activityTiles', () => {
  it('reads requests and 429s against the previous period, with a requests chart', () => {
    const t = byId(activityTiles(base));
    expect(t.requests).toMatchObject({ kind: 'ready', value: '1,936', delta: { kind: 'up' }, upIs: 'good' });
    expect(t.requests.kind === 'ready' && t.requests.chart?.values.length).toBe(96);
    // 41 refused now, none before.
    expect(t.refused).toMatchObject({ kind: 'ready', value: '41', delta: { kind: 'new' }, chart: null });
  });

  it('shows the month’s spend with no change, and a model-spend chart for the range', () => {
    const t = byId(activityTiles(base));
    expect(t.spend).toMatchObject({ kind: 'ready', value: '$12.50', delta: null, note: 'This month, estimate' });
    expect(t.spend.kind === 'ready' && t.spend.chart?.caption).toBe('Models, last 24 hours');
    expect(byId(activityTiles({ ...base, gpuPrice: null })).spend).toMatchObject({ chart: null });
  });

  it('does not compare 30 days with the 30 before, which the meters no longer keep', () => {
    const t = byId(activityTiles({ ...base, range: '30d' }));
    expect(t.requests).toMatchObject({ delta: null, note: 'The previous 30 days aren’t kept' });
  });

  it('counts sandboxes started and failed in the range against the window before', () => {
    const items = [
      sb(NOW - HOUR, 'oom', NOW - HOUR / 2),
      sb(NOW - 2 * HOUR),
      sb(NOW - 30 * HOUR, 'terminated', NOW - 29 * HOUR),
    ];
    const t = byId(activityTiles({ ...base, sandboxes: ready({ items, truncated: false }) }));
    expect(t.started).toMatchObject({ value: '2', delta: { kind: 'up', pct: 100 }, upIs: 'neutral' });
    expect(t.failed).toMatchObject({ value: '1', delta: { kind: 'new' }, upIs: 'bad' });
  });

  it('says a cut-short list is a floor, without a change', () => {
    const items = [sb(NOW - HOUR), sb(NOW - 2 * HOUR)];
    const t = byId(activityTiles({ ...base, range: '7d', sandboxes: ready({ items, truncated: true }) }));
    expect(t.started).toMatchObject({ value: '2+', delta: null, note: 'Only your latest 2 sandboxes are read' });
  });

  it('counts blocked egress over the last 24 hours whatever the range, and says so', () => {
    const items = [denied(NOW - HOUR), denied(NOW - 2 * HOUR), denied(NOW - 30 * HOUR)];
    const t = byId(activityTiles({ ...base, range: '7d', egress: ready({ items, truncated: false }) }));
    expect(t.egress).toMatchObject({ value: '2', delta: { kind: 'up', pct: 100 } });
    expect(t.egress.kind === 'ready' && t.egress.note).toBe('Last 24 hours · vs previous 24 hours');
  });

  it('keeps every tile when nothing can be read', () => {
    const t = activityTiles({
      ...base,
      usage: { kind: 'signin' },
      spend: { kind: 'loading' },
      sandboxes: { kind: 'nodata', why: 'Not here' },
      egress: { kind: 'nodata', why: 'Not here' },
    });
    expect(t.wide.map((x) => x.body.kind)).toEqual(['signin', 'loading']);
    expect(t.small.map((x) => x.body.kind)).toEqual(['signin', 'nodata', 'nodata', 'nodata']);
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

  it('draws the tiles with their states and switches the range', () => {
    const onRange = vi.fn();
    const tiles = activityTiles({
      ...base,
      sandboxes: { kind: 'nodata', why: 'Sandboxes aren’t available on this network yet.' },
      egress: { kind: 'loading' },
    });
    act(() =>
      root.render(
        <MemoryRouter>
          <Activity range="24h" onRange={onRange} tiles={tiles} />
        </MemoryRouter>,
      ),
    );
    const tile = (label: string) => host.querySelector(`[role="group"][aria-label="${label}"]`)?.textContent ?? '';
    expect(tile('Model requests')).toContain('1,936');
    expect(tile('Model requests')).toMatch(/▲ \d+(\.\d)?%vs previous 24 hours/);
    expect(tile('Spend')).toContain('$12.50');
    expect(tile('Sandboxes started')).toContain('No data');
    expect(tile('Blocked egress')).toContain('…');
    const week = [...host.querySelectorAll('button')].find((b) => b.textContent === '7 days')!;
    act(() => week.click());
    expect(onRange).toHaveBeenCalledWith('7d');
  });
});
