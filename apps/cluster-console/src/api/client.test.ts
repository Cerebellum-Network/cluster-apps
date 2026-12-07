import { describe, expect, it, vi } from 'vitest';

import { ConsoleApi } from './client';

const ok = () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('ConsoleApi', () => {
  it('sends the session token on every method, including POST', async () => {
    const seen: Record<string, string | undefined> = {};
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      seen[init?.method ?? 'GET'] = h.Authorization;
      return ok();
    });
    const api = new ConsoleApi('https://cb', () => 'tok', fetchImpl);
    await api.get('/x');
    await api.post('/x', {});
    await api.del('/x');
    expect(seen).toEqual({ GET: 'Bearer tok', POST: 'Bearer tok', DELETE: 'Bearer tok' });
  });

  it('sends no Authorization header before sign-in', async () => {
    let auth: string | undefined = 'unset';
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      auth = ((init?.headers ?? {}) as Record<string, string>).Authorization;
      return ok();
    });
    await new ConsoleApi('https://cb', () => null, fetchImpl).post('/auth/challenge', { account: 'aa' });
    expect(auth).toBeUndefined();
  });
});
