import { describe, expect, it, vi } from 'vitest';

import { ApiError, ConsoleApi, query } from './client';
import { failureOf, isCancelled, isNoRole, signIn, toHex } from './signIn';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('signIn', () => {
  it('signs the challenge message as raw bytes and verifies it', async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ url: String(url), body });
      if (String(url).endsWith('/auth/challenge')) {
        return json(200, { challenge_id: 'ch-1', message: 'cluster-console sign-in\nnonce: ab', expires_at: '' });
      }
      return json(200, {
        session: 'tok',
        account: 'aa',
        roles: ['manager'],
        expires_at: '',
        cluster: { id: 'c', name: '' },
      });
    });
    const api = new ConsoleApi('https://backend', () => null, fetchImpl as unknown as typeof fetch);
    const signed: Uint8Array[] = [];
    const signer = {
      type: 'ed25519',
      sign: vi.fn(async (bytes: Uint8Array) => {
        signed.push(bytes);
        return new Uint8Array([0, 1, 254, 255]);
      }),
    };

    const out = await signIn(api, 'aa', signer);
    expect(out.session).toBe('tok');
    expect(new TextDecoder().decode(signed[0])).toBe('cluster-console sign-in\nnonce: ab');
    expect(signer.sign.mock.calls[0][1]).toBe('data');
    expect(calls[0]).toEqual({ url: 'https://backend/api/v1/auth/challenge', body: { account: 'aa' } });
    expect(calls[1].body).toEqual({ challenge_id: 'ch-1', account: 'aa', signature: '0001feff', scheme: 'ed25519' });
  });

  it('passes sr25519 through as the scheme', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'x', message: 'm', expires_at: '' })
        : json(200, JSON.parse(init!.body as string)),
    );
    const api = new ConsoleApi('', () => null, fetchImpl as unknown as typeof fetch);
    const out = (await signIn(api, 'aa', { type: 'sr25519', sign: async () => new Uint8Array([1]) })) as unknown as {
      scheme: string;
    };
    expect(out.scheme).toBe('sr25519');
  });

  it('surfaces a refusal as an ApiError with its code', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'x', message: 'm', expires_at: '' })
        : json(403, { error: 'no role', code: 'no_role' }),
    );
    const api = new ConsoleApi('', () => null, fetchImpl as unknown as typeof fetch);
    await expect(signIn(api, 'aa', { type: 'ed25519', sign: async () => new Uint8Array() })).rejects.toMatchObject({
      status: 403,
      code: 'no_role',
    });
  });
});

describe('ConsoleApi', () => {
  it('sends the session bearer and maps source_unavailable', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer s1');
      return json(503, {
        error: 'answered 404',
        code: 'source_unavailable',
        source: 'resource-manager GET /api/v1/sandboxes',
        source_status: 404,
      });
    });
    const api = new ConsoleApi('https://b', () => 's1', fetchImpl as unknown as typeof fetch);
    const err = await api.get('/sandboxes', { status: 'running', node: '' }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.source).toEqual({
      source: 'resource-manager GET /api/v1/sandboxes',
      status: 404,
      detail: 'answered 404',
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://b/api/v1/sandboxes?status=running');
  });

  it('flags 401 as unauthorized', async () => {
    const api = new ConsoleApi('', () => null, (async () =>
      json(401, { code: 'no_session', error: 'x' })) as unknown as typeof fetch);
    const err = await api.get('/summary').catch((e) => e);
    expect(err.isUnauthorized).toBe(true);
  });
});

describe('helpers', () => {
  it('builds queries without empty values', () => {
    expect(query({ a: 'x', b: '', c: undefined, d: null, e: 0 })).toBe('?a=x&e=0');
    expect(query()).toBe('');
  });
  it('hex-encodes', () => {
    expect(toHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
  });
});

describe('signIn in one step', () => {
  it('tells the caller once the wallet has signed, before the backend answers', async () => {
    const order: string[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      order.push(String(url).endsWith('/auth/challenge') ? 'challenge' : 'verify');
      return String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'x', message: 'm', expires_at: '' })
        : json(200, {
            session: 't',
            account: 'aa',
            roles: ['manager'],
            expires_at: '',
            cluster: { id: 'c', name: '' },
          });
    });
    const api = new ConsoleApi('', () => null, fetchImpl as unknown as typeof fetch);
    const signer = {
      type: 'ed25519',
      sign: async () => {
        order.push('sign');
        return new Uint8Array([1]);
      },
    };
    await signIn(api, 'aa', signer, () => order.push('signed'));
    expect(order).toEqual(['challenge', 'sign', 'signed', 'verify']);
  });

  it('knows when the wallet needs one more click', async () => {
    const { needsClick, walletMessage } = await import('./signIn');
    expect(needsClick({ code: 'gesture-required' })).toBe(true);
    expect(needsClick({ code: 'popup-blocked' })).toBe(true);
    expect(needsClick(new Error('x'))).toBe(false);
    expect(walletMessage({ code: 'user-cancelled' })).toBe('Sign-in was cancelled in the wallet.');
    expect(walletMessage(new Error('x'))).toBeNull();
  });
});

describe('signIn key types and bearer', () => {
  const ok = { session: 'tok', account: 'aa', roles: [], expires_at: '', cluster: { id: 'c', name: '' } };
  it('rejects an unknown signer type before asking the wallet to sign', async () => {
    const fetchImpl = vi.fn();
    const api = new ConsoleApi('https://backend', () => null, fetchImpl as unknown as typeof fetch);
    const sign = vi.fn();
    await expect(signIn(api, 'aa', { type: 'ecdsa', sign })).rejects.toThrow(/unsupported key type \(ecdsa\)/);
    expect(sign).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('sends sr25519 as sr25519', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(init?.body as string));
      return String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'c', message: 'm', expires_at: '' })
        : json(200, ok);
    });
    const api = new ConsoleApi('https://backend', () => null, fetchImpl as unknown as typeof fetch);
    await signIn(api, 'aa', { type: 'sr25519', sign: async () => new Uint8Array([1]) });
    expect((bodies[1] as { scheme: string }).scheme).toBe('sr25519');
  });
  it('post sends the bearer when a session exists and none otherwise', async () => {
    const seen: (string | undefined)[] = [];
    const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init?.headers as Record<string, string>).Authorization);
      return json(200, {});
    });
    let token: string | null = null;
    const api = new ConsoleApi('https://backend', () => token, fetchImpl as unknown as typeof fetch);
    await api.post('/x', {});
    token = 'tok';
    await api.post('/x', {});
    expect(seen).toEqual([undefined, 'Bearer tok']);
  });
});

describe('isNoRole', () => {
  it('is true only for the backend refusing a wallet with no role', () => {
    expect(isNoRole(new ApiError(403, 'no_role', 'no role'))).toBe(true);
    expect(isNoRole(new ApiError(403, 'manager_only', 'managers only'))).toBe(false);
    expect(isNoRole(new Error('no_role'))).toBe(false);
  });
});

describe('create a new wallet', () => {
  const key = '0xAB12cd34';
  const createWallet = async () => ({
    publicKeyHex: key,
    signer: { type: 'sr25519', sign: async () => new Uint8Array([1]) },
  });

  it('registers, signs, and a wallet with no role shows its full key', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'x', message: 'm', expires_at: '' })
        : json(403, { error: 'no role', code: 'no_role' }),
    );
    const api = new ConsoleApi('', () => null, fetchImpl as unknown as typeof fetch);
    const cw = await createWallet();
    const err = await signIn(api, 'ab12cd34', cw.signer).catch((e) => e);
    expect(isNoRole(err)).toBe(true);
    const shown = failureOf(err, cw.publicKeyHex, (e) => String(e));
    expect(shown.deniedKey).toBe('ab12cd34');
    expect(shown.error).toBeTruthy();
  });

  it('a closed or cancelled wallet window is not an error', () => {
    for (const code of ['popup-closed', 'user-cancelled']) {
      const e = Object.assign(new Error('x'), { code });
      expect(isCancelled(e)).toBe(true);
      expect(failureOf(e, null, String)).toEqual({ error: null, deniedKey: null });
    }
    expect(failureOf(new Error('boom'), null, () => 'boom').error).toBe('boom');
  });
});
