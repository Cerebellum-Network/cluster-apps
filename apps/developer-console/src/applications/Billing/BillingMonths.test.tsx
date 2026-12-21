// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Prices, Statement } from '~/billing/api';
import { ComputeError, type ComputeClient } from '~/compute/client';
import { ComputeContext, type Compute } from '~/compute/ComputeProvider';
import { BillingMonths } from './BillingMonths';

vi.mock('~/inference/metricsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/inference/metricsApi')>()),
  queryMetrics: async () => [],
}));
vi.mock('~/inference/useUsage', () => ({
  useUsageKey: () => ({ state: { kind: 'ready', key: 'tok', expiresAt: 0 }, onAuthError: vi.fn(), retry: vi.fn() }),
}));
vi.mock('~/inference/useInference', () => ({ useModels: () => ({ cards: [] }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MIN = 60_000;
const NOW = Date.parse('2026-12-16T12:00:00Z');

/** A usage record a minute from `from`, for `minutes`: 15 CPU-s and 30 GiB-s billed in each. */
const running = (from: string, minutes: number) =>
  Array.from({ length: minutes }, (_, i) => {
    const t = Date.parse(from) + i * MIN;
    return {
      period_start: new Date(t).toISOString(),
      period_end: new Date(t + MIN).toISOString(),
      billed_cpu_s: 15,
      billed_ram_gib_s: 30,
    };
  });

/** A compute gateway over `records`, as the API documents both reads: newest first by page, and summed by period_end. */
function gateway(records: ReturnType<typeof running>): ComputeClient {
  const newest = [...records].sort((a, b) => b.period_start.localeCompare(a.period_start));
  return {
    usageRecords: async (q: { since?: string; limit: number; cursor?: string }) => {
      const all = newest.filter((r) => !q.since || Date.parse(r.period_start) >= Date.parse(q.since));
      const at = Number(q.cursor ?? 0);
      const next = at + q.limit;
      return { items: all.slice(at, next), next_cursor: next < all.length ? String(next) : null };
    },
    usageSummary: async (q: { since: string; until: string }) => {
      const in_ = records.filter((r) => {
        const end = Date.parse(r.period_end);
        return end >= Date.parse(q.since) && end < Date.parse(q.until);
      });
      return {
        totals: {
          sandboxes: in_.length ? 1 : 0,
          records: in_.length,
          billed_cpu_s: in_.reduce((n, r) => n + r.billed_cpu_s, 0),
          billed_ram_gib_s: in_.reduce((n, r) => n + r.billed_ram_gib_s, 0),
        },
        sandboxes: [],
        next_cursor: null,
      };
    },
  } as unknown as ComputeClient;
}

const compute = (client: ComputeClient): Compute => ({
  status: 'ready',
  bucketId: '7',
  client,
  error: null,
  gatewayUrl: 'x',
  network: 'devnet',
  onAuthError: vi.fn(),
  retry: vi.fn(),
  ensureBucket: vi.fn(),
  refreshBuckets: async () => {},
  tokenExpiresAt: null,
  storeTokenAsSecret: null,
});

const loaded = <T,>(data: T) => ({ data, loading: false, error: null, settled: true, reload: () => undefined });
const PRICES: Prices = {
  cluster_id: '0xc1',
  read_at: '2026-12-16T12:00:00Z',
  cpu_usd_per_unit: '0.0001',
  ram_usd_per_unit: '0',
  gpu_usd_per_unit: '0',
};
const statement = (month: string, status: Statement['status']) =>
  ({ month, status, totals: { charges_usd_cents: 100 }, estimate: null }) as unknown as Statement;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

async function show(client: ComputeClient, months: Statement[]) {
  await act(async () =>
    root.render(
      <ComputeContext.Provider value={compute(client)}>
        <BillingMonths statements={loaded(months)} payments={[]} prices={loaded(PRICES)} nameOf={(id) => id} />
      </ComputeContext.Provider>,
    ),
  );
  for (let i = 0; i < 5; i += 1) await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
}

const open = (label: string) =>
  act(async () => (host.querySelector(`button[aria-label="Show ${label}"]`) as HTMLButtonElement).click());

describe('BillingMonths: sandboxes', () => {
  it('counts every minute of a sandbox that has run for days', async () => {
    // 50 hours: 3,000 records, 45,000 CPU-s.
    await show(gateway(running('2026-12-10T00:00:00Z', 3000)), [statement('2026-12', 'open')]);
    expect(host.textContent).toContain('12.5 vCPU-h');
    expect(host.textContent).toContain('25 GiB-h');
    expect(host.textContent).toContain('Used this month$4.50');
  });

  it('shows a past month’s sandboxes however much ran since', async () => {
    const client = gateway([...running('2026-11-05T00:00:00Z', 240), ...running('2026-12-02T00:00:00Z', 6000)]);
    await show(client, [statement('2026-12', 'open'), statement('2026-11', 'final')]);
    await open('November 2026');
    expect(host.textContent).not.toContain('No sandboxes this month');
    expect(host.textContent).toContain('1 vCPU-h');
  });

  it('puts a month’s last minute in that month', async () => {
    const client = gateway(running('2026-11-30T23:59:00Z', 1));
    await show(client, [statement('2026-12', 'open'), statement('2026-11', 'final')]);
    expect(host.textContent).toContain('No sandboxes this month');
    await open('November 2026');
    expect(host.textContent?.match(/No sandboxes this month/g)).toHaveLength(1);
    expect(host.textContent).toContain('<0.01 vCPU-h');
  });

  it('says the read failed, never that there were none', async () => {
    const refuse = async () => {
      throw new ComputeError(502, 'bad gateway');
    };
    const client = { usageRecords: refuse, usageSummary: refuse } as unknown as ComputeClient;
    await show(client, [statement('2026-12', 'open')]);
    expect(host.textContent).not.toContain('No sandboxes this month');
    expect(host.textContent).toContain('Couldn’t read sandbox usage.');
  });
});
