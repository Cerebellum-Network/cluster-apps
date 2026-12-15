// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Plan } from '~/billing/plans';
import { SessionContext, type Session, type SessionState } from '~/wallet/session';
import Login from './Login';

const pro: Plan = {
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  period: 'month',
  included_cents: 1000,
  limits: { inference_max_in_flight: 20 },
};
const free: Plan = { ...pro, id: 'free', name: 'Free', fee_cents: 0, included_cents: 0 };

vi.mock('~/billing/useBilling', () => {
  const loadable = (data: unknown) => ({ data, loading: false, error: null, settled: true, reload: () => {} });
  return {
    usePlans: () => ({ ...loadable([free, pro]), trials: null, custom: [] }),
    usePrices: () => loadable(null),
  };
});
vi.mock('~/inference/useInference', () => ({
  useModels: () => ({
    cards: [
      {
        id: 'm-7',
        name: 'Gemma',
        task: 'chat',
        capacity: { status: 'available' },
        hosting: { external: false, label: '' },
        pricePerMillion: null,
      },
    ],
    loading: false,
    error: null,
  }),
}));
// A real hook inside, as the real one has: a render that skips it is React error #300.
vi.mock('~/cluster/useClusterStats', async () => {
  const { useState } = await import('react');
  return { useClusterSummary: () => useState(null)[0] };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const connect = vi.fn();
const createWallet = vi.fn();

const session = (state: SessionState): Session =>
  ({ state, resuming: false, connect, createWallet, cancel: () => {} }) as unknown as Session;

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
const page = (state: SessionState) => (
  <SessionContext.Provider value={session(state)}>
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  </SessionContext.Provider>
);
const render = (state: SessionState) => act(async () => root.render(page(state)));
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
const where = () => document.querySelector('[data-testid="where"]')?.textContent;

beforeEach(() => {
  sessionStorage.clear();
  connect.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Choose a plan, signed out', () => {
  it('starts the wallet sign-in at once and never shows the intermediate panel', async () => {
    await render('idle');
    await act(async () => button('Choose Pro').click());
    expect(connect).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('console.chosenPlan')).toBe('pro');
    expect(document.body.textContent).not.toContain('sign in with your wallet, or create one');
    expect(document.body.textContent).not.toContain('Create a new wallet');
    expect(createWallet).not.toHaveBeenCalled();
  });

  it("continues into Pro's subscribe step once sign-in succeeds", async () => {
    await render('idle');
    await act(async () => button('Choose Pro').click());
    await render('connecting');
    await render('connected');
    expect(where()).toBe('/billing?plan=pro');
  });

  it('continues after a page reload mid sign-in, from the stored plan', async () => {
    sessionStorage.setItem('console.chosenPlan', 'pro');
    await render('connected');
    expect(where()).toBe('/billing?plan=pro');
  });

  it('Choose Free signs in, then lands on the dashboard, not billing', async () => {
    await render('idle');
    await act(async () => button('Choose Free').click());
    expect(connect).toHaveBeenCalledTimes(1);
    await render('connected');
    expect(where()).not.toContain('/billing');
  });

  it('a cancelled sign-in invokes nothing more and clears the stored plan', async () => {
    await render('idle');
    await act(async () => button('Choose Pro').click());
    await render('connecting');
    await render('idle');
    expect(sessionStorage.getItem('console.chosenPlan')).toBeNull();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('sign in with your wallet, or create one');
    // A later plain sign-in does not land on the plan picked before.
    await render('connected');
    expect(where()).not.toContain('plan=pro');
  });
});

describe('Try it and Get started', () => {
  it('opens the call for that model once signed in, and survives a reload mid sign-in', async () => {
    await render('idle');
    await act(async () => button('Try it').click());
    expect(connect).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('console.tryTarget')).toBe('m-7');
    // The page reloads during sign-in: a fresh mount, signed in.
    act(() => root.unmount());
    root = createRoot(host);
    await render('connected');
    expect(where()).toBe('/inference?quickstart=1&model=m-7');
    expect(sessionStorage.getItem('console.tryTarget')).toBeNull();
  });

  it('Get started lands on Inference with no model', async () => {
    await render('idle');
    await act(async () => button('Get started').click());
    await render('connected');
    expect(where()).toBe('/inference');
  });
});

describe('A plain sign-in after an abandoned attempt', () => {
  it('Sign in drops a stale chosen plan and model', async () => {
    sessionStorage.setItem('console.chosenPlan', 'pro');
    sessionStorage.setItem('console.tryTarget', 'm-7');
    await render('idle');
    await act(async () => button('Sign in').click());
    expect(connect).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('console.chosenPlan')).toBeNull();
    expect(sessionStorage.getItem('console.tryTarget')).toBeNull();
    await render('connected');
    expect(where()).toBe('/');
  });

  it('Create a wallet drops a stale chosen plan too', async () => {
    sessionStorage.setItem('console.chosenPlan', 'pro');
    await render('idle');
    await act(async () => button('New here? Create a wallet').click());
    expect(createWallet).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('console.chosenPlan')).toBeNull();
    await render('connected');
    expect(where()).toBe('/');
  });
});

describe('A returning wallet', () => {
  it('resuming on /login after the page rendered lands on the console', async () => {
    await render('idle');
    await render('connected');
    expect(where()).toBe('/');
  });
});
