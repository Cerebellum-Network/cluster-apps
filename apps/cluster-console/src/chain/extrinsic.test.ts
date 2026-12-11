import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { signatureFor, type ExtrinsicSigner } from './extrinsic';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const seen: { bytes: Uint8Array; intent?: string; text?: string }[] = [];
const wallet: ExtrinsicSigner = {
  sign: async (bytes, intent, opts) => {
    seen.push({ bytes, intent, text: opts?.humanReadable });
    return new Uint8Array(sign(null, Buffer.from(bytes), privateKey));
  },
};
// Stands in for blake2-256: only which bytes reach the wallet matters here.
const hash = (u8: Uint8Array) => new Uint8Array(createHash('sha256').update(u8).digest());
const unhex = (h: string) => Buffer.from(h.slice(2), 'hex');

describe('signatureFor', () => {
  it('signs a payload of up to 256 bytes as it is, tagged ed25519', async () => {
    const raw = new Uint8Array(256).fill(7);
    const sig = unhex(await signatureFor(raw, hash, wallet, 'Register node'));
    expect(sig.length).toBe(65);
    expect(sig[0]).toBe(0x00);
    expect(verify(null, Buffer.from(raw), publicKey, sig.subarray(1))).toBe(true);
    expect(seen.at(-1)).toMatchObject({ intent: 'extrinsic', text: 'Register node' });
    expect(seen.at(-1)?.bytes).toEqual(raw);
  });

  it('signs the hash of a longer payload', async () => {
    const raw = new Uint8Array(257).fill(9);
    const sig = unhex(await signatureFor(raw, hash, wallet, 'Join'));
    expect(seen.at(-1)?.bytes).toEqual(hash(raw));
    expect(verify(null, Buffer.from(hash(raw)), publicKey, sig.subarray(1))).toBe(true);
  });

  it('refuses a signature that is not ed25519-sized', async () => {
    const short: ExtrinsicSigner = { sign: async () => new Uint8Array(65) };
    await expect(signatureFor(new Uint8Array(4), hash, short, 'x')).rejects.toThrow(/65-byte/);
  });
});
