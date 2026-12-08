import { describe, expect, it } from 'vitest';

import type { OperatorOutcome } from '~/api/signIn';

import { completeSignIn } from './completeSignIn';
import { OperatorSessions } from './operatorSessions';
import { saveStoredFor } from './storage';

const sessionStore = () => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as unknown as Storage;
};

const now = Date.parse('2029-01-01T00:00:00Z');
const expires = '2030-01-01T00:00:00Z';
const outcome = (id: string): OperatorOutcome => ({
  op: { id, name: id, url: `https://${id}` },
  result: {
    ok: true,
    info: { session: `tok-${id}`, account: 'aa', expires_at: expires, roles: [], cluster: { id: 'c', name: '' } },
  },
});

describe('the first sign-in of a tab', () => {
  it('keeps a session at every operator: no second sign-in per provider', () => {
    const store = sessionStore();
    const operators = new OperatorSessions(
      () => store,
      undefined,
      () => now,
    );
    completeSignIn(
      () => saveStoredFor({ token: 'console', account: 'aa', expiresAt: expires }, now, () => store),
      operators,
      [outcome('verda'), outcome('nebius')],
    );
    expect(operators.signedIn('verda')).toBe(true);
    expect(operators.signedIn('nebius')).toBe(true);
    expect(operators.token('verda')).toBe('tok-verda');
  });
});
