import type { MachineReport, ProviderInvite } from '~/api/join';

const MODES: Record<string, string> = { storage: 'Storage', full: 'Full', cache: 'Cache' };

/**
 * `create_node`'s node params from the machine's own report: the address the
 * checks dialled is the one registered. Null with the reason when the report
 * cannot make a storage node.
 */
export function nodeParams(
  r: MachineReport | undefined,
): { params: unknown; error: null } | { params: null; error: string } {
  if (!r) return { params: null, error: 'The machine has not reported yet.' };
  const mode = MODES[r.mode.toLowerCase()];
  if (!mode)
    return {
      params: null,
      error: `A ${r.mode} machine is not a storage node; this page registers storage nodes only.`,
    };
  const p = r.ports ?? {};
  if (!r.host || !p.http || !p.grpc || !p.p2p)
    return { params: null, error: 'The report has no host or no http, grpc and p2p ports.' };
  return {
    params: { StorageParams: { mode, host: r.host, httpPort: p.http, grpcPort: p.grpc, p2pPort: p.p2p } },
    error: null,
  };
}

/** The node key the chain knows the node by: the machine's ed25519 key. */
export const nodeKeyOf = (inv: ProviderInvite | null) =>
  inv?.machine?.node_key ? { StoragePubKey: '0x' + inv.machine.node_key.replace(/^0x/, '') } : null;
