import { useEffect, useState } from 'react';
import { ApiPromise, WsProvider } from '@polkadot/api';

import { config } from '~/config';

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How long to wait before connecting again after a failed connection. */
const RETRY_MS = 5000;

/**
 * The chain the provider's wallet signs for, connected for the page. A failed
 * connection is said and tried again, so a blip of the node does not need a
 * reload.
 */
export function useChain() {
  const [api, setApi] = useState<ApiPromise | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const url = config.chainUrl;
    if (!url)
      return setError('This console has no blockchain set (chainUrl in its config.js). Tell the cluster’s team.');
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const provider = new WsProvider(url, 2500);
    ApiPromise.create({ provider, noInitWarn: true, throwOnConnect: true })
      .then((a) => {
        if (!live) return void a.disconnect();
        setApi(a);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(`Cannot reach the blockchain at ${url}: ${reason(e)}. Trying again…`);
        void provider.disconnect().catch(() => {});
        retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
      });
    return () => {
      live = false;
      clearTimeout(retry);
      void provider.disconnect().catch(() => {});
    };
  }, [attempt]);
  return { api, error };
}

/** 1 CERE in planck. */
export const CERE = 10_000_000_000n;

/** A CERE amount for people: whole CERE without decimals, else up to four. */
export function cereWords(planck: bigint): string {
  const whole = planck / CERE;
  if (planck % CERE === 0n) return `${whole.toLocaleString('en-US')} CERE`;
  return `${(Number(planck) / Number(CERE)).toFixed(4).replace(/0+$/, '')} CERE`;
}

/**
 * Who registered the storage node with this key (hex, no 0x): the provider
 * account as hex, or null when the chain has no such node. Read before
 * signing create_node, so a second click, a reload or a slow finality does
 * not send it twice.
 */
export async function registeredBy(api: ApiPromise, nodeKey: string): Promise<string | null> {
  const node = (await api.query.ddcNodes.storageNodes('0x' + nodeKey.replace(/^0x/, ''))) as unknown as {
    isSome: boolean;
    unwrap(): { providerId: { toHex(): string } };
  };
  if (!node.isSome) return null;
  return node.unwrap().providerId.toHex().replace(/^0x/, '').toLowerCase();
}

/** The cluster's storage node deposit, or null when the chain does not say. */
export async function nodeDeposit(api: ApiPromise, cluster: string): Promise<bigint | null> {
  const q = api.query.ddcClusters.clustersGovParams as unknown as
    | ((id: string) => Promise<{ isSome: boolean; unwrap(): { storageBondSize: { toBigInt(): bigint } } }>)
    | undefined;
  if (!q) return null;
  const p = await q('0x' + cluster.replace(/^0x/, ''));
  return p.isSome ? p.unwrap().storageBondSize.toBigInt() : null;
}
