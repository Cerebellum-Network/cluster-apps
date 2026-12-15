import type { ApiPromise } from '@polkadot/api';
import type { Signer, SubmittableExtrinsic } from '@polkadot/api/types';

/** The part of the SSCP wallet's signer a transaction needs (`CefSigner` from @cef-ai/wallet). */
export interface ExtrinsicSigner {
  sign(bytes: Uint8Array, intent?: 'extrinsic', opts?: { humanReadable?: string }): Promise<Uint8Array>;
}

/** MultiSignature's variant index for an ed25519 signature: the wallet's Cere key is ed25519. */
const ED25519 = 0x00;

const toHex = (u8: Uint8Array) => '0x' + Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The signature a transaction carries, from the payload's SCALE bytes. As in
 * every Substrate signer, a payload longer than 256 bytes is signed as its
 * blake2-256 hash. The wallet signs the bytes as given and shows its consent
 * screen for the `extrinsic` intent; the result is tagged ed25519.
 */
export async function signatureFor(
  raw: Uint8Array,
  hash: (u8: Uint8Array) => Uint8Array,
  wallet: ExtrinsicSigner,
  humanReadable: string,
): Promise<string> {
  const bytes = raw.length > 256 ? hash(raw) : raw;
  const sig = await wallet.sign(bytes, 'extrinsic', { humanReadable });
  if (sig.length !== 64) throw new Error(`The wallet returned a ${sig.length}-byte signature; ed25519 is 64`);
  const tagged = new Uint8Array(65);
  tagged[0] = ED25519;
  tagged.set(sig, 1);
  return toHex(tagged);
}

/** A polkadot.js signer that asks the SSCP wallet for each signature. */
export function walletSigner(api: ApiPromise, wallet: ExtrinsicSigner, humanReadable: string): Signer {
  let id = 0;
  return {
    signPayload: async (payload) => {
      const raw = api.registry
        .createType('ExtrinsicPayload', payload, { version: payload.version })
        .toU8a({ method: true });
      return {
        id: ++id,
        signature: (await signatureFor(
          raw,
          (u8) => api.registry.hash(u8).toU8a(),
          wallet,
          humanReadable,
        )) as `0x${string}`,
      };
    },
  };
}

export interface Included {
  /** Block hash the transaction is in. */
  block: string;
}

/** A transaction the chain refused, with the pallet error when it named one (e.g. `ddcClusters.NodeIsNotAuthorized`). */
export class ChainError extends Error {
  constructor(
    message: string,
    readonly pallet: string | null = null,
  ) {
    super(message);
    this.name = 'ChainError';
  }
}

/** The account's next nonce on the chain, not in the pool: a second call right after the first does not reuse it. */
export async function nonceOf(api: ApiPromise, account: string): Promise<number> {
  const info = (await api.query.system.account(hex(account))) as unknown as { nonce: { toNumber(): number } };
  return info.nonce.toNumber();
}

const hex = (account: string) => (account.startsWith('0x') ? account : '0x' + account);

/**
 * Has the wallet sign `tx` as `account` (hex public key), for the account's
 * next nonce. `period` is how many blocks the signature stays good for (a
 * power of two); without it, polkadot.js's few minutes.
 */
export async function signTx(
  api: ApiPromise,
  tx: SubmittableExtrinsic<'promise'>,
  account: string,
  wallet: ExtrinsicSigner,
  humanReadable: string,
  period?: number,
): Promise<{ tx: SubmittableExtrinsic<'promise'>; nonce: number }> {
  const nonce = await nonceOf(api, account);
  const signed = await tx.signAsync(hex(account), {
    signer: walletSigner(api, wallet, humanReadable),
    nonce,
    ...(period ? { era: period } : {}),
  });
  return { tx: signed, nonce };
}

/** Sends a signed transaction and resolves once it is in a block; rejects with the pallet error when it failed there. */
export function send(api: ApiPromise, tx: SubmittableExtrinsic<'promise'>): Promise<Included> {
  return new Promise<Included>((resolve, reject) => {
    let unsub: (() => void) | null = null;
    let done = false;
    const finish = (f: () => void) => {
      if (done) return;
      done = true;
      f();
      unsub?.();
    };
    tx.send(({ status, dispatchError }) => {
      if (dispatchError) {
        if (dispatchError.isModule) {
          const e = api.registry.findMetaError(dispatchError.asModule);
          const name = `${e.section}.${e.name}`;
          return finish(() => reject(new ChainError(`${name}: ${e.docs.join(' ')}`.trim(), name)));
        }
        return finish(() => reject(new ChainError(dispatchError.toString())));
      }
      if (status.isInBlock) finish(() => resolve({ block: status.asInBlock.toHex() }));
      else if (status.isDropped || status.isInvalid || status.isUsurped)
        finish(() => reject(new ChainError(`Transaction ${status.type}`)));
    })
      .then((u) => {
        unsub = u;
        if (done) u();
      })
      .catch((e: unknown) => finish(() => reject(e instanceof Error ? e : new Error(String(e)))));
  });
}
