// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { activityCharts } from '~/applications/Home/activity';
import { attentionItems } from '~/applications/Home/Overview';
import { EMPTY_USAGE, type ExitKind, type Sandbox } from '~/compute/types';
import SandboxList from './SandboxList';

// Home's alerts, Home's chart and the list say the same sandboxes failed.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-12-16T12:00:00Z');
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const ended = (
  id: string,
  exit_kind: ExitKind,
  exit_reason: string,
  exit_code: number | null = null,
  status: Sandbox['status'] = 'terminated',
) =>
  ({
    id,
    status,
    exit_kind,
    exit_reason,
    exit_code,
    created_at: at(30),
    started_at: at(29),
    ended_at: at(10),
    image: { ref: 'python:3.12-slim', digest: null },
    node: 'n'.repeat(64),
    labels: {},
    resources: { cpu: 1, memory: 1024 },
    usage: EMPTY_USAGE,
  }) as unknown as Sandbox;

const CODE = ended('sb-code', 'main_exited', 'exited with code 2', 2);
const OOM = ended('sb-oom', 'oom', 'oom_killed', 137);
const START = ended('sb-start', 'failed', 'failed: image pull no such image', null, 'failed');
const TIMEOUT = ended('sb-timeout', 'timeout', 'timeout (300s)', 137);
const FAILED = [CODE, OOM, START, TIMEOUT];
const FINE = [
  ended('sb-clean', 'main_exited', 'exited with code 0', 0),
  ended('sb-mine', 'terminated', 'terminated by API', 137),
  ended('sb-idle', 'idle_timeout', 'idle_timeout (60s)', 137),
];
const ALL = [...FAILED, ...FINE];

vi.mock('~/compute/ComputeProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/compute/ComputeProvider')>()),
  useCompute: () => ({ bucketId: '7' }),
}));
vi.mock('~/compute/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/compute/hooks')>()),
  useSandboxes: () => ({ data: { items: ALL, truncated: false }, loading: false, error: null }),
}));
vi.mock('../components/NewSandboxDialog', () => ({ NewSandboxDialog: () => null }));

/** The sandboxes Home alerts on, with what it says about each. */
const alerts = (sandboxes: Sandbox[]) =>
  attentionItems({ balance: 5, runwayDays: null, sandboxes, refused: [], now: NOW });

describe('Home: what failed', () => {
  it('alerts on each failed ending, and says which it was', () => {
    const titleOf = (s: Sandbox) => alerts([s])[0]?.title;
    expect(titleOf(CODE)).toMatch(/stopped: exited with code 2$/);
    expect(titleOf(OOM)).toMatch(/stopped: out of memory$/);
    expect(titleOf(START)).toMatch(/stopped: failed to start$/);
    expect(titleOf(TIMEOUT)).toMatch(/stopped: timed out$/);
  });

  it('alerts on nothing that ended as meant', () => {
    expect(alerts(FINE)).toEqual([]);
  });

  it('counts the same ones in the chart', () => {
    const { sandboxes } = activityCharts({
      range: '24h',
      nowMs: NOW,
      usage: { kind: 'loading' },
      prices: { kind: 'loading' },
      sandboxes: { kind: 'ready', data: { items: ALL, truncated: false } },
    });
    expect(sandboxes.lines.find((l) => l.key === 'failed')?.total).toBe(FAILED.length);
  });
});

describe('SandboxList: what failed', () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SandboxList />
        </MemoryRouter>,
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const rows = () => [...host.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
  const filter = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label))!;

  it('reads Failed on the same ones, and Finished on the rest', () => {
    for (const s of FAILED) expect(rows().find((r) => r.includes(s.id))).toMatch(/^Failed/);
    for (const s of FINE) expect(rows().find((r) => r.includes(s.id))).toMatch(/^Finished/);
  });

  it('filters by the same rule', () => {
    expect(filter('Failed').textContent).toBe('Failed4');
    act(() => filter('Failed').click());
    expect(rows()).toHaveLength(FAILED.length);
    for (const s of FAILED) expect(rows().some((r) => r.includes(s.id))).toBe(true);
    act(() => filter('Finished').click());
    expect(rows()).toHaveLength(FINE.length);
  });
});
