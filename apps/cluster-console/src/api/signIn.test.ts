import { describe, expect, it, vi } from 'vitest';

import { ApiError, ConsoleApi, query } from './client';
import { toHex } from './delegation';
import { failureOf, isCancelled, isNoRole, normalizeKey } from './signIn';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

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

describe('wallet errors', () => {
  it('knows when the wallet needs one more click', async () => {
    const { needsClick, walletMessage } = await import('./signIn');
    expect(needsClick({ code: 'gesture-required' })).toBe(true);
    expect(needsClick({ code: 'popup-blocked' })).toBe(true);
    expect(needsClick(new Error('x'))).toBe(false);
    expect(walletMessage({ code: 'user-cancelled' })).toBe('Sign-in was cancelled in the wallet.');
    expect(walletMessage(new Error('x'))).toBeNull();
  });
});
describe('bearer', () => {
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

describe('a failed sign-in', () => {
  it('a wallet with no role shows its full key', () => {
    const err = new ApiError(403, 'no_role', 'no role');
    const shown = failureOf(err, '0xAB12cd34', (e) => String(e));
    expect(shown.deniedKey).toBe('ab12cd34');
    expect(shown.error).toBeTruthy();
  });

  it('shows no key for other failures', () => {
    const err = new ApiError(403, 'manager_only', 'managers only');
    expect(failureOf(err, '0xAB12cd34', String).deniedKey).toBeNull();
    expect(failureOf(new ApiError(403, 'no_role', 'x'), null, String).deniedKey).toBeNull();
  });

  it('a closed or cancelled wallet window is not an error', () => {
    for (const code of ['popup-closed', 'user-cancelled']) {
      const e = Object.assign(new Error('x'), { code });
      expect(isCancelled(e)).toBe(true);
      expect(failureOf(e, null, String)).toEqual({ error: null, deniedKey: null });
    }
    expect(failureOf(new Error('boom'), null, () => 'boom').error).toBe('boom');
    expect(failureOf({ code: 'popup-blocked' }, null, String).error).toMatch(/blocked the wallet window/);
  });

  it('reads a wallet key as the backend knows the account', () => {
    expect(normalizeKey(' 0xAB12cd34 ')).toBe('ab12cd34');
  });
});
