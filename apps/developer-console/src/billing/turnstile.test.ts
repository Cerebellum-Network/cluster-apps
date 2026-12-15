// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';

import { ApiError, paymentApi, type BillingAuth } from './api';
import { BROWSER_CHECK_FAILED, registrationRefusal } from './register';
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

type Opts = {
  execution?: string;
  callback: (t: string) => void;
  'error-callback': () => void;
  'timeout-callback': () => void;
  'expired-callback': () => void;
};
const install = (render: (el: HTMLElement, o: Opts) => string) => {
  const execute = vi.fn();
  const remove = vi.fn();
  (window as { turnstile?: unknown }).turnstile = { render: vi.fn(render), execute, remove };
  return { execute, remove };
};
const boxes = () => document.body.querySelectorAll('div').length;

describe('turnstileToken hardening', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('runs on execute, not inside render, so the challenge starts once', async () => {
    const { execute } = install((_el, o) => {
      queueMicrotask(() => o.callback('t'));
      return 'w';
    });
    await turnstileToken('k');
    const render = (window as { turnstile?: { render: ReturnType<typeof vi.fn> } }).turnstile!.render;
    expect(render.mock.calls[0][1]).toMatchObject({ execution: 'execute' });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('survives a callback fired inside render, and cleans up', async () => {
    const { execute, remove } = install((_el, o) => {
      o.callback('sync-token');
      return 'w9';
    });
    expect(await turnstileToken('k')).toBe('sync-token');
    expect(remove).toHaveBeenCalledWith('w9');
    expect(execute).not.toHaveBeenCalled();
    expect(boxes()).toBe(0);
  });

  it('survives an error fired inside render: no token, box removed', async () => {
    install((_el, o) => {
      o['error-callback']();
      return 'w';
    });
    expect(await turnstileToken('k')).toBeNull();
    expect(boxes()).toBe(0);
  });

  it.each(['error-callback', 'timeout-callback', 'expired-callback'] as const)(
    'gives no token and removes the box on %s',
    async (name) => {
      const { remove } = install((_el, o) => {
        queueMicrotask(() => o[name]());
        return 'w';
      });
      expect(await turnstileToken('k')).toBeNull();
      expect(remove).toHaveBeenCalledWith('w');
      expect(boxes()).toBe(0);
    },
  );

  it('gives up after the timeout when the widget never answers (blocked), and removes the box', async () => {
    vi.useFakeTimers();
    const { remove } = install(() => 'w');
    const p = turnstileToken('k', 5000);
    await vi.advanceTimersByTimeAsync(4999);
    expect(boxes()).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await p).toBeNull();
    expect(remove).toHaveBeenCalledWith('w');
    expect(boxes()).toBe(0);
  });

  it('removes the box when render throws', async () => {
    install(() => {
      throw new Error('blocked');
    });
    expect(await turnstileToken('k')).toBeNull();
    expect(boxes()).toBe(0);
  });
});

describe('registrationRefusal', () => {
  const coded = (code: string) => new ApiError(409, 'x', code);
  it('says signups are closed when sold out', () => {
    expect(registrationRefusal(coded('sold_out'), 'closed')).toBe('closed');
  });
  it('surfaces turnstile_required and turnstile_failed', () => {
    expect(registrationRefusal(coded('turnstile_required'), 'closed')).toBe(BROWSER_CHECK_FAILED);
    expect(registrationRefusal(coded('turnstile_failed'), 'closed')).toBe(BROWSER_CHECK_FAILED);
  });
  it('says nothing for other failures', () => {
    expect(registrationRefusal(coded('card_declined'), 'closed')).toBeNull();
    expect(registrationRefusal(new Error('network'), 'closed')).toBeNull();
    expect(registrationRefusal(null, 'closed')).toBeNull();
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
