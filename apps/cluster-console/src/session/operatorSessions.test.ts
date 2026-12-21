import { describe, expect, it, vi } from 'vitest';

import { getHosts } from '../api/cloud';
import type { Operator } from '../api/operators';

import { OperatorSessions } from './operatorSessions';
import { loadOperatorStored, loadStored, saveOperatorStored, saveStoredFor, type KeyValueStore } from './storage';

const memory = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

const verda: Operator = { id: 'verda', name: 'Cere · Verda', url: 'https://io-verda.example/' };
const nebius: Operator = { id: 'nebius', name: 'Cere · Nebius', url: 'https://io-nebius.example' };
const info = (session: string, expires_at = '2030-01-01T00:00:00Z') => ({ session, account: 'aa', expires_at });

describe('OperatorSessions', () => {
  it('keeps one token per operator and sends each only to its own operator', async () => {
    const store = memory();
    const calls: { url: string; auth?: string }[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), auth: (init?.headers as Record<string, string>).Authorization });
      return json({ hosts: [] });
    });
    const sessions = new OperatorSessions(() => store, fetchImpl as unknown as typeof fetch);
    sessions.adopt('verda', info('tok-verda'));
    sessions.adopt('nebius', info('tok-nebius'));

    await getHosts(sessions.api(verda));
    await getHosts(sessions.api(nebius));

    expect(calls).toEqual([
      { url: 'https://io-verda.example/api/v1/cloud/hosts', auth: 'Bearer tok-verda' },
      { url: 'https://io-nebius.example/api/v1/cloud/hosts', auth: 'Bearer tok-nebius' },
    ]);
  });

  it('sends the Authorization header on POST as well', async () => {
    const store = memory();
    const seen: (string | undefined)[] = [];
    const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init?.headers as Record<string, string>).Authorization);
      return json({});
    });
    const sessions = new OperatorSessions(() => store, fetchImpl as unknown as typeof fetch);
    sessions.adopt('verda', info('tok'));
    await sessions.api(verda).post('/cloud/hosts/h1/stop', {});
    expect(seen).toEqual(['Bearer tok']);
  });

  it('sends no token before sign-in, and reads a new sign-in at once', async () => {
    const store = memory();
    const seen: (string | undefined)[] = [];
    const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init?.headers as Record<string, string>).Authorization);
      return json({});
    });
    const sessions = new OperatorSessions(() => store, fetchImpl as unknown as typeof fetch);
    const api = sessions.api(verda);
    expect(sessions.signedIn('verda')).toBe(false);
    await api.get('/session');
    sessions.adopt('verda', info('tok'));
    await api.get('/session');
    expect(seen).toEqual([undefined, 'Bearer tok']);
    expect(sessions.api(verda)).toBe(api);
  });

  it('keeps the session in storage per operator and restores it', () => {
    const store = memory();
    new OperatorSessions(() => store).adopt('verda', info('tok'));
    expect([...store.data.keys()]).toEqual(['cluster-console.operator.verda']);
    const again = new OperatorSessions(() => store);
    expect(again.token('verda')).toBe('tok');
    expect(again.token('nebius')).toBeNull();
  });

  it('drops an expired session, and one that was dropped', () => {
    const store = memory();
    let now = Date.parse('2026-12-01T00:00:00Z');
    const sessions = new OperatorSessions(
      () => store,
      undefined,
      () => now,
    );
    sessions.adopt('verda', info('tok', '2026-12-01T01:00:00Z'));
    expect(sessions.signedIn('verda')).toBe(true);
    now = Date.parse('2026-12-01T01:00:01Z');
    expect(sessions.signedIn('verda')).toBe(false);
    expect(store.data.size).toBe(0);

    sessions.adopt('nebius', info('t2', '2026-12-02T00:00:00Z'));
    sessions.drop('nebius');
    expect(sessions.token('nebius')).toBeNull();
  });

  it('ignores a sign-in answer without a token', () => {
    const store = memory();
    const sessions = new OperatorSessions(() => store);
    sessions.adopt('verda', { account: 'aa', expires_at: '2030-01-01T00:00:00Z' });
    expect(sessions.signedIn('verda')).toBe(false);
  });

  it('records what sign-once got: tokens kept per operator, failures kept for "Sign in again"', () => {
    const store = memory();
    const sessions = new OperatorSessions(() => store);
    const boom = new Error('down');
    sessions.record([
      { op: verda, result: { ok: true, info: { ...info('tok'), roles: [], cluster: { id: 'c', name: '' } } } },
      { op: nebius, result: { ok: false, error: boom } },
    ]);
    expect(sessions.token('verda')).toBe('tok');
    expect(sessions.failure('verda')).toBeNull();
    expect(sessions.signedIn('nebius')).toBe(false);
    expect(sessions.failure('nebius')).toBe(boom);
    // A later sign-in clears the failure.
    sessions.adopt('nebius', info('t2'));
    expect(sessions.failure('nebius')).toBeNull();
  });
});

describe('a wallet switch in the same tab', () => {
  const sessionStore = () => {
    const data = new Map<string, string>();
    return {
      data,
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    } as unknown as Storage & { data: Map<string, string> };
  };
  const mine = (account: string) => ({ token: 't', account, expiresAt: '2030-01-01T00:00:00Z' });
  const now = Date.parse('2029-01-01T00:00:00Z');

  it('drops the operator tokens of the previous wallet when another wallet signs in', () => {
    const store = sessionStore();
    saveStoredFor(mine('A'), now, () => store);
    saveOperatorStored('verda', mine('A'), () => store);
    saveStoredFor(mine('B'), now, () => store);
    expect(loadOperatorStored('verda', now, () => store)).toBeNull();
    expect(loadStored(now, () => store)?.account).toBe('B');
  });

  it('drops them when the previous console session is gone', () => {
    const store = sessionStore();
    saveOperatorStored('verda', mine('A'), () => store);
    saveStoredFor(mine('B'), now, () => store);
    expect(loadOperatorStored('verda', now, () => store)).toBeNull();
  });

  it('keeps them when the same wallet signs in again', () => {
    const store = sessionStore();
    saveStoredFor(mine('A'), now, () => store);
    saveOperatorStored('verda', mine('A'), () => store);
    saveStoredFor(mine('A'), now, () => store);
    expect(loadOperatorStored('verda', now, () => store)?.account).toBe('A');
  });
});
