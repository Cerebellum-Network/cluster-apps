// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountBarStrip } from './AccountBarStrip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loaded = <T,>(data: T) => ({ data, loading: false, error: null, settled: true, reload: () => undefined });
const loading = { data: null, loading: true, error: null, settled: false, reload: () => undefined };
const TRIALS = { signup_cents: 100, card_cents: 900, full_cents: 1000 };
const CREDIT = {
  id: 'p1',
  kind: 'credit',
  status: 'succeeded',
  reason: 'trial_signup',
  funding_status: 'queued',
  amount_cents: 100,
};

/** What each billing hook answers now. */
let now: Record<'profile' | 'plans' | 'balance' | 'payments', object>;
let late: ReadonlySet<string>;
vi.mock('~/billing/useBilling', () => ({
  useProfile: () => now.profile,
  usePlans: () => now.plans,
  useBalance: () => now.balance,
  usePayments: () => now.payments,
  useStatements: () => loaded([]),
  useLateDeposits: () => late,
}));
vi.mock('~/billing/useAddCard', () => ({ useAddCard: () => ({ starting: false, error: null, start: vi.fn() }) }));

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  late = new Set();
  now = {
    profile: loaded({ card: null }),
    plans: { ...loaded([]), trials: null },
    balance: loaded(0),
    payments: loaded([]),
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const bar = () => {
  act(() =>
    root.render(
      <MemoryRouter>
        <AccountBarStrip />
      </MemoryRouter>,
    ),
  );
  return host.textContent ?? '';
};

describe('AccountBarStrip', () => {
  it('is not red at $0 until plans, payments and balance have all settled', () => {
    now.plans = { ...loading, trials: null };
    now.payments = loading;
    expect(bar()).toBe('');
    now.payments = loaded([]);
    expect(bar()).toBe('');
    now.plans = { ...loaded([]), trials: null };
    now.payments = loading;
    expect(bar()).toBe('');
    now.payments = loaded([]);
    expect(bar()).toContain('Your balance is $0.');
  });

  it('goes straight to the card offer when the plans bring one', () => {
    now.plans = { ...loading, trials: null };
    expect(bar()).toBe('');
    now.plans = { ...loaded([]), trials: TRIALS };
    expect(bar()).toContain('Add a card to get $10.00 in credits.');
  });

  it('is red at $0 when the plans could not be read', () => {
    now.plans = { ...loaded(null), error: 'down', trials: null };
    expect(bar()).toContain('Your balance is $0.');
  });

  it('explains a deposit still under way after the give-up window', () => {
    now.payments = loaded([CREDIT]);
    expect(bar()).toBe('');
    late = new Set(['p1']);
    expect(bar()).toContain('$1.00 in credits hasn’t reached your balance yet.');
  });
});
