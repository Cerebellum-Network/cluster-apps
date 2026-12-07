// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';

import { paymentApi, type BillingAuth } from './api';
import { TURNSTILE_SCRIPT, turnstileToken } from './turnstile';

const scripts = () => [...document.head.querySelectorAll('script')].map((s) => s.src);

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { turnstile?: unknown }).turnstile;
  document.head.innerHTML = '';
});

describe('turnstileToken', () => {
  it('with no site key loads nothing and yields no token', async () => {
    expect(await turnstileToken('')).toBeNull();
    expect(await turnstileToken(undefined)).toBeNull();
    expect(scripts()).toEqual([]);
  });

  it('with a site key loads the script and resolves the invisible widget token', async () => {
    const render = vi.fn((_el: HTMLElement, o: { callback: (t: string) => void }) => {
      queueMicrotask(() => o.callback('tok-1'));
      return 'w1';
    });
    const execute = vi.fn();
    (window as { turnstile?: unknown }).turnstile = { render, execute, remove: vi.fn() };
    expect(await turnstileToken('site-key')).toBe('tok-1');
    expect(render.mock.calls[0][1]).toMatchObject({ sitekey: 'site-key', size: 'invisible' });
    expect(execute).toHaveBeenCalledWith('w1');
  });

  it('loads the Cloudflare script once and waits for it', async () => {
    const p = turnstileToken('site-key');
    expect(scripts()).toEqual([TURNSTILE_SCRIPT]);
    (window as { turnstile?: unknown }).turnstile = {
      render: (_el: HTMLElement, o: { callback: (t: string) => void }) => (
        queueMicrotask(() => o.callback('tok-2')), 'w'
      ),
      execute: vi.fn(),
      remove: vi.fn(),
    };
    document.head.querySelector('script')?.dispatchEvent(new Event('load'));
    expect(await p).toBe('tok-2');
  });
});

describe('register header', () => {
  const auth: BillingAuth = { getToken: async () => 't', refresh: async () => 't' };
  const headersSent = async (token?: string | null) => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    await paymentApi(auth, 'https://pay.test').register('abc', 'v1', null, token);
    vi.unstubAllGlobals();
    return new Headers((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
  };

  it('sends X-Turnstile-Token when it has a token', async () => {
    expect((await headersSent('tok-9')).get('X-Turnstile-Token')).toBe('tok-9');
  });
  it('sends no X-Turnstile-Token without a token', async () => {
    expect((await headersSent(null)).has('X-Turnstile-Token')).toBe(false);
    expect((await headersSent()).has('X-Turnstile-Token')).toBe(false);
  });
});
