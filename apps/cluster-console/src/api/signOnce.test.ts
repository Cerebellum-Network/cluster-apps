import { describe, expect, it, vi } from 'vitest';

import { ConsoleApi } from './client';
import type { Operator } from './operators';
import { signOnce, signOperator, type OperatorTarget } from './signIn';
import type { SessionInfo } from './types';

const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)));
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Verify {
  challenge_id: string;
  account: string;
  signature: string;
  scheme: string;
  signed_message?: string;
  session_key?: string;
  session_key_signature?: string;
}

/** A service: issues a challenge whose message names it, and records what it is asked to verify. */
function service(name: string, o: { down?: boolean; refuse?: number; session?: Partial<SessionInfo> } = {}) {
  const verifies: Verify[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (o.down) throw new TypeError('Failed to fetch');
    if (String(url).endsWith('/auth/challenge')) {
      return json(200, {
        challenge_id: `ch-${name}`,
        message: `cluster-console sign-in\nservice: ${name}`,
        expires_at: '',
      });
    }
    verifies.push(JSON.parse(init!.body as string) as Verify);
    if (o.refuse) return json(o.refuse, { error: 'refused', code: 'not_member' });
    return json(200, {
      session: `tok-${name}`,
      account: 'aa',
      roles: [],
      expires_at: '',
      cluster: { id: 'c', name: '' },
      ...o.session,
    });
  });
  return {
    api: new ConsoleApi(`https://${name}`, () => null, fetchImpl as unknown as typeof fetch),
    verifies,
    fetchImpl,
  };
}

const op = (id: string): Operator => ({ id, name: id, url: `https://${id}` });
const target = (id: string, o?: Parameters<typeof service>[1]): OperatorTarget & ReturnType<typeof service> => {
  const s = service(id, o);
  return { op: op(id), api: s.api, verifies: s.verifies, fetchImpl: s.fetchImpl };
};
const providers = (...ids: string[]): Partial<SessionInfo> => ({
  providers: [{ account: 'p', name: 'Cere', operators: ids.map((i) => op(i)) }],
});

const signerOf = () => {
  const signed: string[] = [];
  const signer = {
    type: 'sr25519',
    sign: vi.fn(async (bytes: Uint8Array) => {
      signed.push(new TextDecoder().decode(bytes));
      return new Uint8Array([1, 2, 3]);
    }),
  };
  return { signer, signed };
};

const proofHolds = async (v: Verify, message: string) => {
  const pub = await crypto.subtle.importKey(
    'raw',
    fromHex(v.session_key!),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pub,
    fromHex(v.session_key_signature!),
    new TextEncoder().encode(message),
  );
};

describe('signOnce', () => {
  it('asks the wallet for ONE signature over D and verifies it at the console, then at the operators of the session', async () => {
    const consoleSvc = service('console', { session: providers('verda', 'nebius') });
    const verda = target('verda');
    const nebius = target('nebius');
    const { signer, signed } = signerOf();
    const order: string[] = [];
    const out = await signOnce(consoleSvc.api, 'aa', signer, [verda, nebius], () => order.push('signed'));

    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(signer.sign.mock.calls[0][1]).toBe('data');
    const d = signed[0];
    const key = consoleSvc.verifies[0].session_key!;
    expect(d).toBe(
      `cluster-console sign-in\nsession key: ${key}\n---\n` +
        'cluster-console sign-in\nservice: console\n---\n' +
        'cluster-console sign-in\nservice: verda\n---\n' +
        'cluster-console sign-in\nservice: nebius',
    );

    for (const [svc, name] of [
      [consoleSvc, 'console'],
      [verda, 'verda'],
      [nebius, 'nebius'],
    ] as const) {
      const v = svc.verifies[0];
      expect(v).toMatchObject({
        challenge_id: `ch-${name}`,
        account: 'aa',
        signed_message: d,
        signature: '010203',
        scheme: 'sr25519',
        session_key: key,
      });
      // Each service gets a proof over its own challenge, made by the same key.
      expect(await proofHolds(v, `cluster-console sign-in\nservice: ${name}`)).toBe(true);
    }
    expect(await proofHolds(verda.verifies[0], 'cluster-console sign-in\nservice: nebius')).toBe(false);
    expect(out.session.session).toBe('tok-console');
    expect(out.operators.map((o) => [o.op.id, o.result.ok])).toEqual([
      ['verda', true],
      ['nebius', true],
    ]);
    expect(order).toEqual(['signed']);
  });

  it('verifies only the operators the session lists, and never an operator it was not admitted to', async () => {
    const consoleSvc = service('console', { session: providers('verda') });
    const verda = target('verda');
    const other = target('other');
    const { signer } = signerOf();
    const out = await signOnce(consoleSvc.api, 'aa', signer, [verda, other]);
    expect(verda.verifies).toHaveLength(1);
    expect(other.verifies).toHaveLength(0);
    expect(out.operators.map((o) => o.op.id)).toEqual(['verda']);
  });

  it('a wallet with no providers still gets its console session, with no operator verified', async () => {
    const consoleSvc = service('console');
    const verda = target('verda');
    const { signer } = signerOf();
    const out = await signOnce(consoleSvc.api, 'aa', signer, [verda]);
    expect(out.session.session).toBe('tok-console');
    expect(out.operators).toEqual([]);
    expect(verda.verifies).toHaveLength(0);
  });

  it('skips an operator that is down: D leaves it out and it is reported for "Sign in again"', async () => {
    const consoleSvc = service('console', { session: providers('verda', 'nebius') });
    const verda = target('verda', { down: true });
    const nebius = target('nebius');
    const { signer, signed } = signerOf();
    const out = await signOnce(consoleSvc.api, 'aa', signer, [verda, nebius]);
    expect(signed[0]).not.toContain('service: verda');
    expect(signed[0]).toContain('service: nebius');
    const byId = Object.fromEntries(out.operators.map((o) => [o.op.id, o.result]));
    expect(byId.verda.ok).toBe(false);
    expect(byId.nebius.ok).toBe(true);
  });

  it('an operator that refuses the wallet does not fail the sign-in', async () => {
    const consoleSvc = service('console', { session: providers('verda') });
    const verda = target('verda', { refuse: 403 });
    const { signer } = signerOf();
    const out = await signOnce(consoleSvc.api, 'aa', signer, [verda]);
    expect(out.session.session).toBe('tok-console');
    const r = out.operators[0].result;
    expect(r.ok).toBe(false);
    expect(!r.ok && (r.error as { code: string }).code).toBe('not_member');
  });

  it('stops when the console backend refuses: no operator is verified', async () => {
    const consoleSvc = service('console', { refuse: 403 });
    const verda = target('verda');
    const { signer } = signerOf();
    await expect(signOnce(consoleSvc.api, 'aa', signer, [verda])).rejects.toMatchObject({ status: 403 });
    expect(verda.verifies).toHaveLength(0);
  });

  it('fails when the console backend is down, before asking the wallet to sign', async () => {
    const consoleSvc = service('console', { down: true });
    const { signer } = signerOf();
    await expect(signOnce(consoleSvc.api, 'aa', signer, [])).rejects.toThrow();
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it('rejects an unsupported key type before any request', async () => {
    const consoleSvc = service('console');
    await expect(signOnce(consoleSvc.api, 'aa', { type: 'ecdsa', sign: vi.fn() }, [])).rejects.toThrow(
      /unsupported key type \(ecdsa\)/,
    );
    expect(consoleSvc.fetchImpl).not.toHaveBeenCalled();
  });
});

describe('signOperator ("Sign in again")', () => {
  it('re-runs the flow for that operator alone: one wallet signature over only its challenge', async () => {
    const verda = target('verda');
    const { signer, signed } = signerOf();
    const info = await signOperator(verda.api, 'aa', signer);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(info.session).toBe('tok-verda');
    const v = verda.verifies[0];
    expect(signed[0]).toBe(
      `cluster-console sign-in\nsession key: ${v.session_key}\n---\ncluster-console sign-in\nservice: verda`,
    );
    expect(await proofHolds(v, 'cluster-console sign-in\nservice: verda')).toBe(true);
  });

  it('throws the operator refusal so the page can show it', async () => {
    const verda = target('verda', { refuse: 403 });
    const { signer } = signerOf();
    await expect(signOperator(verda.api, 'aa', signer)).rejects.toMatchObject({ code: 'not_member' });
  });
});
