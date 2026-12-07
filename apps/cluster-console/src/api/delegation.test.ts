import { describe, expect, it } from 'vitest';

import { buildDelegationMessage, generateSessionKey, signProof, toHex } from './delegation';

const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)));

describe('delegation message', () => {
  it('is the header, the key, then every challenge message joined by ---, console first', () => {
    expect(buildDelegationMessage('04ab', ['console msg', 'op1 msg', 'op2 msg'])).toBe(
      'cluster-console sign-in\nsession key: 04ab\n---\nconsole msg\n---\nop1 msg\n---\nop2 msg',
    );
  });

  it('keeps a multi-line challenge message whole as one block', () => {
    const challenge = 'cluster-console sign-in\nnonce: ab\nexpires: x';
    const d = buildDelegationMessage('04ff', [challenge]);
    expect(d.startsWith('cluster-console sign-in\nsession key: 04ff\n---\n')).toBe(true);
    expect(d.endsWith(`\n---\n${challenge}`)).toBe(true);
  });

  it('hex-encodes bytes', () => {
    expect(toHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
  });
});

describe('session key', () => {
  it('is a P-256 key whose private half cannot be exported, and whose public half is the raw point', async () => {
    const k = await generateSessionKey();
    expect(k.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('jwk', k.privateKey)).rejects.toThrow();
    expect(k.publicKeyHex).toMatch(/^04[0-9a-f]{128}$/);
  });
});

describe('proof', () => {
  it('is IEEE P1363 r||s in hex (64 bytes), verifying under the public key over its own message only', async () => {
    const k = await generateSessionKey();
    const proof = await signProof(k, 'the challenge');
    expect(proof).toMatch(/^[0-9a-f]{128}$/);
    const pub = await crypto.subtle.importKey(
      'raw',
      fromHex(k.publicKeyHex),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const verify = (msg: string) =>
      crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromHex(proof), new TextEncoder().encode(msg));
    expect(await verify('the challenge')).toBe(true);
    expect(await verify('another challenge')).toBe(false);
  });
});
