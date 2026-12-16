// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ComputeError } from '~/compute/client';
import { monthOf } from '~/billing/usage';
import CreditsChip from './CreditsChip';

const loaded = <T,>(data: T) => ({ data, loading: false, error: null, settled: true, reload: () => undefined });
const usageSummary = vi.hoisted(() => vi.fn());
const queryMetrics = vi.hoisted(() => vi.fn());

vi.mock('~/billing/useBilling', () => ({
  useProfile: () => loaded({ card: { brand: 'visa' } }),
  usePlans: () => ({ ...loaded([]), trials: null }),
  useBalance: () => loaded(20),
  usePayments: () => loaded([]),
  useStatements: () =>
    loaded([{ month: monthOf(Date.now()), status: 'open', totals: {}, estimate: { month_total_cents: 900 } }]),
  usePrices: () =>
    loaded({
      cluster_id: '0xc1',
      read_at: '2026-12-16T12:00:00Z',
      cpu_usd_per_unit: '0.0001',
      ram_usd_per_unit: '0',
      gpu_usd_per_unit: '1',
    }),
}));
vi.mock('~/billing/useAddCard', () => ({ useAddCard: () => ({ starting: false, error: null, start: vi.fn() }) }));
vi.mock('~/inference/useUsage', () => ({
  useUsageKey: () => ({ state: { kind: 'ready', key: 'tok', expiresAt: 0 }, onAuthError: vi.fn(), retry: vi.fn() }),
}));
vi.mock('~/inference/metricsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/inference/metricsApi')>()),
  queryMetrics,
}));
vi.mock('~/compute/ComputeProvider', async (importOriginal) => {
  const real = await importOriginal<typeof import('~/compute/ComputeProvider')>();
  const value = { status: 'ready', bucketId: '7', client: { usageSummary }, error: null, onAuthError: vi.fn() };
  return {
    ...real,
    ComputeProvider: ({ children }: { children: ReactNode }) => (
      <real.ComputeContext.Provider value={value as never}>{children}</real.ComputeContext.Provider>
    ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  usageSummary.mockReset().mockResolvedValue({ totals: { billed_cpu_s: 45_000, billed_ram_gib_s: 0 } });
  queryMetrics
    .mockReset()
    .mockImplementation(async (_key: string, q: { metric: string }) =>
      q.metric.includes('gpu_units') ? [{ labels: { model: 'glm' }, points: [[0, 2]] }] : [],
    );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const render = () =>
  act(async () =>
    root.render(
      <MemoryRouter>
        <CreditsChip />
      </MemoryRouter>,
    ),
  );
async function open() {
  await render();
  await act(async () => host.querySelector('button')!.click());
  for (let i = 0; i < 5; i += 1) await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
  return document.querySelector('.MuiPopover-paper')!.textContent;
}

describe('CreditsChip', () => {
  it('shows what the month has used so far, not the month-end forecast', async () => {
    // $2 of GPU units and 45,000 CPU-s at $0.0001; the service forecasts $9 by the month's end.
    const popover = await open();
    expect(popover).toContain('Current spend$6.50');
    expect(popover).not.toContain('$9.00');
  });

  it('says what is missing from the figure when the sandboxes can’t be read', async () => {
    usageSummary.mockRejectedValue(new ComputeError(502, 'bad gateway'));
    const popover = await open();
    expect(popover).toContain('Current spend$2.00');
    expect(popover).toContain('Couldn’t read sandbox usage.');
  });

  it('reads nothing until it is opened', async () => {
    await render();
    expect(usageSummary).not.toHaveBeenCalled();
    expect(queryMetrics).not.toHaveBeenCalled();
  });
});
