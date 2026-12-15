import type { ApiPromise } from '@polkadot/api';

import { signTx, type ExtrinsicSigner } from './extrinsic';

/**
 * The provider's registration (`create_node`), signed while the wallet is open
 * for signing in and sent later, on "Start earning": the wallet is asked once.
 * Kept for this tab only. It is good for this machine at this address and for
 * a few hours; when it no longer fits, the page asks the wallet again.
 */
export interface Signed {
  invite: string;
  account: string;
  nodeKey: string;
  /** create_node's params, as JSON: what the machine reported when it was signed. */
  params: string;
  /** The signed transaction. */
  tx: string;
  nonce: number;
  /** A signature is for one chain and one runtime version. */
  genesis: string;
  spec: number;
  /** The last block it can go into. */
  until: number;
}

/** What a registration is signed for, and must still be for when it is sent. */
export type For = Pick<Signed, 'invite' | 'account' | 'nodeKey' | 'params' | 'nonce' | 'genesis' | 'spec'>;

/** Blocks left below which it is not sent: it has to get into one. */
const MARGIN = 10;

/** Whether `s` can be sent as it is at block `head`. */
export const stillGood = (s: Signed | null, now: For, head: number): s is Signed =>
  !!s &&
  s.invite === now.invite &&
  s.account === now.account &&
  s.nodeKey === now.nodeKey &&
  s.params === now.params &&
  s.nonce === now.nonce &&
  s.genesis === now.genesis &&
  s.spec === now.spec &&
  head + MARGIN <= s.until;

/** The longest a signature may live, at most `want` blocks: the chain forgets older block hashes. */
export function longestEra(blockHashCount: number, want = 2048): number {
  let p = 4;
  while (p * 2 <= Math.min(blockHashCount, want)) p *= 2;
  return p;
}

const KEY = 'cluster-console:registration';

export const registrationStore = {
  get(): Signed | null {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Signed | null;
    } catch {
      return null;
    }
  },
  set: (s: Signed) => sessionStorage.setItem(KEY, JSON.stringify(s)),
  clear: () => sessionStorage.removeItem(KEY),
};

export const createNode = (api: ApiPromise, nodeKey: string, params: string) =>
  api.tx.ddcNodes.createNode({ StoragePubKey: '0x' + nodeKey.replace(/^0x/, '') }, JSON.parse(params));

/** The chain's head and what a signature made now would be for. */
export async function chainNow(api: ApiPromise) {
  const head = (await api.rpc.chain.getHeader()).number.toNumber();
  return { head, genesis: api.genesisHash.toHex() as string, spec: api.runtimeVersion.specVersion.toNumber() };
}

/** Has the wallet sign the registration now, to be sent later. */
export async function signRegistration(
  api: ApiPromise,
  wallet: ExtrinsicSigner,
  r: Pick<Signed, 'invite' | 'account' | 'nodeKey' | 'params'>,
  humanReadable: string,
): Promise<Signed> {
  const count = (api.consts.system.blockHashCount as unknown as { toNumber(): number }).toNumber();
  const { tx, nonce } = await signTx(
    api,
    createNode(api, r.nodeKey, r.params),
    r.account,
    wallet,
    humanReadable,
    longestEra(count),
  );
  const { head, genesis, spec } = await chainNow(api);
  return { ...r, tx: tx.toHex(), nonce, genesis, spec, until: tx.era.asMortalEra.death(head) };
}
