import { describe, expect, it, vi } from 'vitest';

import { ApiError, ConsoleApi } from './client';
import { isNotMember } from './operators';
import { signOperator } from './signIn';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('isNotMember', () => {
  it('is true only for the operator refusing a wallet that is not a member', () => {
    expect(isNotMember(new ApiError(403, 'not_member', 'not a member'))).toBe(true);
    expect(isNotMember(new ApiError(403, 'no_role', 'no role'))).toBe(false);
    expect(isNotMember(new ApiError(401, 'not_member', 'x'))).toBe(false);
    expect(isNotMember(new Error('not_member'))).toBe(false);
  });

  it('is what an operator sign-in throws for a wallet that may not act for the provider', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/auth/challenge')
        ? json(200, { challenge_id: 'c', message: 'm', expires_at: '' })
        : json(403, { error: 'not a member', code: 'not_member' }),
    );
    const api = new ConsoleApi('https://io', () => null, fetchImpl as unknown as typeof fetch);
    const signer = { type: 'sr25519', sign: async () => new Uint8Array([1]) };
    const err = await signOperator(api, 'aa', signer).catch((e: unknown) => e);
    expect(isNotMember(err)).toBe(true);
    expect(fetchImpl.mock.calls.map(([u]) => String(u))).toEqual([
      'https://io/api/v1/auth/challenge',
      'https://io/api/v1/auth/verify',
    ]);
  });
});
