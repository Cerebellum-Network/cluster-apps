// @vitest-environment happy-dom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppStoreContext } from '../hooks';
import type { AppStore } from '../stores';
import { SessionContext, type Session } from '../wallet/session';
import { FUNDING_GIVE_UP_MS, FUNDING_POLL_MS } from './accountBar';
import {
  useBalance,
  useEnsureRegistered,
  useFundingWatch,
  useLateDeposits,
  usePayments,
  usePlans,
  useProfile,
  useStatements,
} from './useBilling';

const api = vi.hoisted(() => ({
  account: vi.fn(),
  balance: vi.fn(),
  payments: vi.fn(),
  statements: vi.fn(),
  plans: vi.fn(),
  register: vi.fn(),
}));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), paymentApi: () => api }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deposit = (id: string, funding_status = 'queued') => ({
  id,
  kind: 'topup_card',
  status: 'succeeded',
  funding_status,
  amount_cents: 2000,
});

let root: Root;
let host: HTMLElement;
let hidden: boolean;
/** The stores outlive a test, so each test signs in as another account. */
let n = 0;
beforeEach(() => {
  vi.useFakeTimers();
  n++;
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  Object.values(api).forEach((f) => f.mockReset());
  api.account.mockResolvedValue({ card: null });
  api.balance.mockResolvedValue(0);
  api.payments.mockResolvedValue([]);
  api.statements.mockResolvedValue([]);
  api.plans.mockResolvedValue({ plans: [], custom: [], trials: { signup_cents: 0, card_cents: 0 } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = async (children: ReactNode) => {
  const store = { accountStore: { account: `0xA${n}`, isReady: () => true } } as unknown as AppStore;
  const session = { delegation: null } as unknown as Session;
  await act(async () =>
    root.render(
      <SessionContext.Provider value={session}>
        <AppStoreContext.Provider value={store}>{children}</AppStoreContext.Provider>
      </SessionContext.Provider>,
    ),
  );
};
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const show = (visible: boolean) =>
  act(async () => {
    hidden = !visible;
    document.dispatchEvent(new Event('visibilitychange'));
  });

describe('useFundingWatch', () => {
  let late: ReadonlySet<string>;
  const Watch = () => {
    useFundingWatch();
    late = useLateDeposits();
    usePayments();
    return null;
  };

  it('reads while a deposit is under way, and calls it late after the give-up window', async () => {
    api.payments.mockResolvedValue([deposit(`d${n}`)]);
    await mount(<Watch />);
    expect(api.payments).toHaveBeenCalledTimes(1);
    await wait(FUNDING_POLL_MS);
    expect(api.payments).toHaveBeenCalledTimes(2);
    await wait(FUNDING_GIVE_UP_MS - 2 * FUNDING_POLL_MS);
    expect(late.has(`d${n}`)).toBe(false);
    await wait(FUNDING_POLL_MS);
    expect(late.has(`d${n}`)).toBe(true);
    const reads = api.payments.mock.calls.length;
    await wait(FUNDING_GIVE_UP_MS);
    expect(api.payments).toHaveBeenCalledTimes(reads);
  });

  it('spends none of the window while hidden, and reads at once when visible again', async () => {
    api.payments.mockResolvedValue([deposit(`d${n}`)]);
    await mount(<Watch />);
    await show(false);
    await wait(10 * FUNDING_GIVE_UP_MS);
    expect(api.payments).toHaveBeenCalledTimes(1);
    expect(late.has(`d${n}`)).toBe(false);

    await show(true);
    expect(api.payments).toHaveBeenCalledTimes(2);
    await wait(FUNDING_POLL_MS);
    expect(api.payments).toHaveBeenCalledTimes(3);
    await wait(FUNDING_GIVE_UP_MS - 2 * FUNDING_POLL_MS);
    expect(late.has(`d${n}`)).toBe(false);
    await wait(FUNDING_POLL_MS);
    expect(late.has(`d${n}`)).toBe(true);
  });

  it('reads once more when a late deposit’s tab is visible again, and stops when it has landed', async () => {
    api.payments.mockResolvedValue([deposit(`d${n}`)]);
    await mount(<Watch />);
    await wait(FUNDING_GIVE_UP_MS);
    const reads = api.payments.mock.calls.length;
    api.payments.mockResolvedValue([deposit(`d${n}`, 'finalized')]);
    await show(false);
    await show(true);
    expect(api.payments).toHaveBeenCalledTimes(reads + 1);
    await show(false);
    await show(true);
    await wait(FUNDING_GIVE_UP_MS);
    expect(api.payments).toHaveBeenCalledTimes(reads + 1);
  });

  it('keeps a late deposit late when another one starts', async () => {
    api.payments.mockResolvedValue([deposit(`d${n}`)]);
    await mount(<Watch />);
    await wait(FUNDING_GIVE_UP_MS);
    api.payments.mockResolvedValue([deposit(`e${n}`), deposit(`d${n}`)]);
    await show(true);
    expect(late.has(`d${n}`)).toBe(true);
    await wait(FUNDING_GIVE_UP_MS);
    expect([...late].sort()).toEqual([`d${n}`, `e${n}`]);
  });
});

describe('useStatements', () => {
  it('is one request for every component that reads it', async () => {
    const seen: unknown[] = [];
    const Reader = ({ i }: { i: number }) => {
      seen[i] = useStatements().data;
      return null;
    };
    api.statements.mockResolvedValue([{ month: '2026-12' }]);
    await mount([<Reader key="a" i={0} />, <Reader key="b" i={1} />, <Reader key="c" i={2} />]);
    expect(api.statements).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(Array(3).fill([{ month: '2026-12' }]));
  });
});

describe('usePlans', () => {
  it('stays settled while the catalogue is read again', async () => {
    let plans!: ReturnType<typeof usePlans>;
    const Reader = () => {
      plans = usePlans();
      return null;
    };
    await mount(<Reader />);
    expect(plans.settled).toBe(true);
    api.plans.mockReturnValue(new Promise(() => undefined));
    await act(async () => plans.reload());
    expect(plans.settled).toBe(true);
  });
});

describe('useEnsureRegistered', () => {
  it('drops what was read before the account existed: the money is unsettled until it is read again', async () => {
    const seen: { registered: boolean; balance: boolean; payments: boolean }[] = [];
    const Reader = () => {
      const profile = useProfile();
      useEnsureRegistered(profile);
      seen.push({ registered: !!profile.data, balance: useBalance().settled, payments: usePayments().settled });
      return null;
    };
    api.account.mockResolvedValue(null);
    api.balance.mockResolvedValue(null);
    api.register.mockImplementation(async () => {
      api.account.mockResolvedValue({ card: null });
      api.balance.mockResolvedValue(0);
      // The sign-up credit's payment is the last answer to arrive.
      api.payments.mockReturnValue(new Promise((r) => setTimeout(() => r([deposit(`d${n}`)]), 1_000)));
    });
    await mount(<Reader />);
    await wait(500);
    expect(seen.at(-1)).toEqual({ registered: true, balance: true, payments: false });
    await wait(1_000);
    expect(seen.at(-1)).toEqual({ registered: true, balance: true, payments: true });
  });
});
