// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Plan } from '~/billing/plans';
import { SessionContext, type Session, type SessionState } from '~/wallet/session';
import Login, { linkChoice, signInError } from './Login';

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
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const connect = vi.fn();
const createWallet = vi.fn();

const session = (state: SessionState): Session =>
  ({ state, resuming: false, connect, createWallet, cancel: () => {} }) as unknown as Session;

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
let entry = '/login';
const page = (state: SessionState) => (
  <SessionContext.Provider value={session(state)}>
    <MemoryRouter initialEntries={[entry]}>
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
  entry = '/login';
  sessionStorage.clear();
  connect.mockReset();
  createWallet.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('linkChoice', () => {
  it('reads the plan and model the website asked for, and nothing odd', () => {
    expect(linkChoice('?plan=pro&model=glm-5.3')).toEqual({ plan: 'pro', model: 'glm-5.3' });
    expect(linkChoice('')).toEqual({ plan: null, model: null });
    expect(linkChoice('?plan=%3Cscript%3E')).toEqual({ plan: null, model: null });
  });
});

describe('signInError', () => {
  it('says what to do when the browser cannot hold the passkey, and passes other errors through', () => {
    expect(signInError('prf-unsupported')).toMatch(/^This browser or passkey manager can’t hold a passkey/);
    expect(signInError('registration-unsupported')).toMatch(/Try the latest Chrome/);
    expect(signInError('user-cancelled')).toBe('user-cancelled');
    expect(signInError(null)).toBeNull();
  });
});

describe('One sign-in screen', () => {
  it('has no plans or models, only Sign in and Create an account', async () => {
    await render('idle');
    expect(document.querySelector('h1')?.textContent).toBe('Sign in or create an account');
    expect(button('Sign in')).toBeTruthy();
    expect(button('Create an account')).toBeTruthy();
    expect(document.body.textContent).toContain('New here? Create an account on the Free plan');
    expect(document.body.textContent).not.toContain('Signing in creates');
    expect(document.body.textContent).not.toContain('Create your account');
    expect(document.body.textContent).toContain('Face ID, Touch ID or your device PIN; there is no password.');
    // The fine print is its own last line, apart from the passkey line.
    const main = document.querySelector('main')!;
    expect(main.lastElementChild?.textContent).toBe('By continuing you accept the terms and privacy policy.');
    expect(document.body.textContent).not.toContain('Choose Pro');
    expect(document.body.textContent).not.toContain('Try it');
  });

  it('names no cluster unless the deployment sets one', async () => {
    await render('idle');
    expect(document.body.textContent).toContain('Developer Console');
    expect(document.body.textContent).not.toMatch(/Dragon|Connected to/);
  });

  it('shows the loading on the button that runs and disables the other', async () => {
    const spinning = (label: string) => !!button(label).querySelector('[role="progressbar"]');
    await render('connecting');
    expect([spinning('Sign in'), spinning('Create an account')]).toEqual([true, false]);
    expect(button('Create an account').disabled).toBe(true);
    await render('waiting');
    expect([spinning('Sign in'), spinning('Create an account')]).toEqual([false, true]);
    expect(button('Sign in').disabled).toBe(true);
  });

  it('Get started (/login) signs in and lands on Home', async () => {
    await render('idle');
    await act(async () => button('Sign in').click());
    expect(connect).toHaveBeenCalledTimes(1);
    expect(createWallet).not.toHaveBeenCalled();
    await render('connected');
    expect(where()).toBe('/');
  });
});

describe('Choose Pro on the website (/login?plan=pro)', () => {
  it('says Pro was chosen, then opens its step on Billing', async () => {
    entry = '/login?plan=pro';
    await render('idle');
    expect(document.body.textContent).toContain('You chose Pro');
    expect(document.body.textContent).toContain('$50 a month, with $10 of usage included');
    await act(async () => button('Sign in').click());
    expect(sessionStorage.getItem('console.chosenPlan')).toBe('pro');
    await render('connecting');
    await render('connected');
    expect(where()).toBe('/billing?plan=pro');
  });

  it('continues after a page reload mid sign-in, from the stored plan', async () => {
    sessionStorage.setItem('console.chosenPlan', 'pro');
    await render('connected');
    expect(where()).toBe('/billing?plan=pro');
  });

  it('a free plan lands on Home', async () => {
    entry = '/login?plan=free';
    await render('idle');
    expect(document.body.textContent).not.toContain('You chose');
    await act(async () => button('Sign in').click());
    await render('connected');
    expect(where()).toBe('/');
  });

  it('a cancelled sign-in clears what it stored but keeps the link’s choice on screen', async () => {
    entry = '/login?plan=pro';
    await render('idle');
    await act(async () => button('Sign in').click());
    await render('connecting');
    await render('idle');
    expect(sessionStorage.getItem('console.chosenPlan')).toBeNull();
    expect(document.body.textContent).toContain('You chose Pro');
  });
});

describe('A model on the website (/login?model=<id>)', () => {
  it('opens the Inference guide for that model, across a reload mid sign-in', async () => {
    entry = '/login?model=m-7';
    await render('idle');
    await act(async () => button('Sign in').click());
    expect(sessionStorage.getItem('console.tryTarget')).toBe('m-7');
    act(() => root.unmount());
    root = createRoot(host);
    entry = '/login';
    await render('connected');
    expect(where()).toBe('/inference?quickstart=1&model=m-7');
    expect(sessionStorage.getItem('console.tryTarget')).toBeNull();
  });
});

describe('Create an account', () => {
  it('opens wallet creation', async () => {
    await render('idle');
    await act(async () => button('Create an account').click());
    expect(createWallet).toHaveBeenCalledTimes(1);
    expect(connect).not.toHaveBeenCalled();
  });

  it('keeps a chosen paid plan, then opens its step on Billing', async () => {
    entry = '/login?plan=pro';
    await render('idle');
    expect(document.body.textContent).toContain('New here? Create an account: your device makes a new passkey.');
    await act(async () => button('Create an account').click());
    expect(createWallet).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('console.chosenPlan')).toBe('pro');
    await render('waiting');
    await render('connected');
    expect(where()).toBe('/billing?plan=pro');
  });
});

describe('A returning wallet', () => {
  it('resuming on /login after the page rendered lands on the console', async () => {
    await render('idle');
    await render('connected');
    expect(where()).toBe('/');
  });
});
