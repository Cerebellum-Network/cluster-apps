// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Account } from '~/billing/api';
import type { Plan } from '~/billing/plans';
import Billing from './Billing';

const pro: Plan = {
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  period: 'month',
  included_cents: 1000,
  limits: { inference_max_in_flight: 20, storage_gb: 500, delivery_gb_month: 500 },
};
const free: Plan = {
  ...pro,
  id: 'free',
  name: 'Free',
  fee_cents: 0,
  included_cents: 0,
  limits: { inference_max_in_flight: 8, storage_gb: 50 },
};
// A new account: on Free, no card.
const profile: Account = {
  account: 'abc',
  status: 'active',
  card: null,
  auto_topup: null,
  spend_alert_cents: null,
  plan: 'free',
  balance: { cere_planck: '0', usd_cents: 500 },
  attention: [],
};

vi.mock('~/hooks', () => ({ useAccount: () => ({ account: '0xabc' }) }));
vi.mock('~/billing/billingConfig', async (orig) => ({
  ...(await orig<typeof import('~/billing/billingConfig')>()),
  isBillingConfigured: () => true,
}));
vi.mock('~/billing/useBilling', () => {
  const loadable = (data: unknown) => ({ data, loading: false, error: null, settled: true, reload: () => {} });
  return {
    usePlans: () => ({ ...loadable([pro, free]), trials: null, custom: [] }),
    usePrices: () => loadable(null),
    useProfile: () => loadable(profile),
    useStatements: () => loadable([]),
    usePayments: () => loadable([]),
    useEnsureRegistered: () => ({ refused: null }),
    usePaymentApi: () => ({}),
    notifyProfileChanged: () => {},
  };
});
// The months and transactions read the gateways; not what these tests are about.
vi.mock('./BillingMonths', () => ({ BillingMonths: () => <p>Months</p> }));
vi.mock('./BillingTransactions', () => ({ BillingTransactions: () => <p>Transactions</p> }));
vi.mock('./BillingPayments', () => ({ BillingPayments: () => <p>Add funds form</p> }));
vi.mock('~/compute/ComputeProvider', () => ({
  ComputeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const Where = () => {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
};
const render = (entry: string) =>
  act(async () =>
    root.render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/billing"
            element={
              <>
                <Billing />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    ),
  );
const body = () => document.body.textContent ?? '';
const where = () => document.querySelector('[data-testid="where"]')?.textContent;
const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const click = (label: string) => act(async () => button(label)!.click());

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Billing tabs', () => {
  it('opens on Overview: balance, plan, payment method, months and transactions', async () => {
    await render('/billing');
    expect(selectedTab()).toBe('Overview');
    expect(body()).toContain('Payment method');
    expect(body()).toContain('Months');
    expect(body()).toContain('Transactions');
    expect(body()).not.toContain('Compare plans');
  });

  it('Plans (?tab=plans) shows the cards, Free as the current plan, and the comparison', async () => {
    await render('/billing?tab=plans');
    expect(selectedTab()).toBe('Plans');
    expect(body()).not.toContain('Payment method');
    expect(body()).not.toContain('Months');
    expect(body()).toContain('Current plan');
    expect(button('Current plan')?.disabled).toBe(true);
    expect(button('Upgrade to Pro')).toBeTruthy();
    expect(body()).toContain('Compare plans');
    expect(body()).toContain('Model requests at once');
    // No step open until one is chosen.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('switches tabs through the URL', async () => {
    await render('/billing');
    await click('Plans');
    expect(where()).toBe('/billing?tab=plans');
    expect(selectedTab()).toBe('Plans');
    await click('Overview');
    expect(where()).toBe('/billing');
    expect(selectedTab()).toBe('Overview');
  });

  it('Change plan on the Plan card goes to the Plans tab', async () => {
    await render('/billing');
    await click('Change plan');
    expect(where()).toBe('/billing?tab=plans');
    expect(body()).toContain('Compare plans');
  });

  it('Upgrade opens the confirm step as a dialog; Back closes it', async () => {
    await render('/billing?tab=plans');
    await click('Upgrade to Pro');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Start Pro');
    await click('Back');
    await act(async () => new Promise((r) => setTimeout(r, 400)));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('?add=1 still opens Add funds, on Overview', async () => {
    await render('/billing?add=1');
    expect(selectedTab()).toBe('Overview');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Add funds form');
  });
});

describe('Plan deep links', () => {
  it('?plan=1 lands on the Plans tab with no step open', async () => {
    await render('/billing?plan=1');
    expect(selectedTab()).toBe('Plans');
    expect(where()).toBe('/billing?tab=plans');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('?plan=pro (the sign-in page’s Choose Pro) opens Pro’s confirm step on the Plans tab', async () => {
    await render('/billing?plan=pro');
    expect(selectedTab()).toBe('Plans');
    expect(where()).toBe('/billing?tab=plans');
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Start Pro');
    expect(
      [...dialog!.querySelectorAll('button')].some((b) => /^Pay \$.* and start Pro$/.test(b.textContent ?? '')),
    ).toBe(true);
  });

  it('?plan=free (already the plan) opens no step', async () => {
    await render('/billing?plan=free');
    expect(selectedTab()).toBe('Plans');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
