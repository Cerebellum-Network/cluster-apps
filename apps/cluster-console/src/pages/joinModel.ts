import type { JoinStageName, MachineReport, ProviderInvite } from '~/api/join';

export type StepState = 'todo' | 'now' | 'waiting' | 'done' | 'failed' | 'ended';

export type StepId = 'invite' | 'code' | 'machine' | 'checks' | 'ask' | 'sign1' | 'deposit' | 'sign2';

export interface Step {
  id: StepId;
  title: string;
  /** Who acts: the provider in the console, the machine, or the cluster (the backend and the chain). */
  who: 'you' | 'machine' | 'cluster';
  state: StepState;
}

/** The node is registered on the chain as the wallet's (signature 1 went through). */
const REGISTERED: JoinStageName[] = ['created', 'staked', 'joined', 'leaving', 'left'];

/** The node is in the cluster, or was and is leaving or left it. */
const MEMBER: JoinStageName[] = ['joined', 'leaving', 'left'];

/** The cluster's manager adds the node (add_node): the provider signs once. */
export const managerAdds = (inv: ProviderInvite | null) => (inv?.joins_by ?? inv?.allowlist?.joins_by) === 'add_node';

/**
 * Each step of the join, from what the backend says of the wallet's invite.
 * One step is `now` (the provider's move) or `waiting` (the machine's or the
 * cluster's); those before it are done. A revoked or expired invite ends
 * every step not done. With add_node there is no signature 2: the cluster's
 * step ends with the node in.
 */
export function joinSteps(inv: ProviderInvite | null): Step[] {
  const stage = inv?.join?.stage ?? 'none';
  const al = inv?.allowlist;
  const adds = managerAdds(inv);
  const done: Record<StepId, boolean> = {
    invite: !!inv,
    code: !!inv?.join_code,
    machine: !!inv?.machine,
    checks: !!inv?.checks?.passed,
    // A key taken off the list before the node joined (its reason says why) is asked for again.
    ask: !!al && (al.state !== 'removed' || stage === 'joined' || stage === 'leaving' || stage === 'left'),
    sign1: REGISTERED.includes(stage),
    deposit: adds
      ? MEMBER.includes(stage)
      : (al?.state === 'added' || stage === 'joined') && REGISTERED.includes(stage) && stage !== 'created',
    sign2: MEMBER.includes(stage),
  };
  const steps: Omit<Step, 'state'>[] = [
    { id: 'invite', title: 'Accept the invite', who: 'you' },
    { id: 'code', title: 'Get a join code', who: 'you' },
    { id: 'machine', title: 'The machine reports with the code', who: 'machine' },
    { id: 'checks', title: 'Checks from outside', who: 'you' },
    { id: 'ask', title: 'Ask to join: the cluster sends the fees', who: 'you' },
    { id: 'sign1', title: 'Signature 1: register the node (create_node)', who: 'you' },
    adds
      ? { id: 'deposit', title: 'The cluster puts down the deposit and adds the node (add_node)', who: 'cluster' }
      : { id: 'deposit', title: 'The cluster puts down the deposit and allowlists the node', who: 'cluster' },
    ...(adds ? [] : [{ id: 'sign2', title: 'Signature 2: join the cluster (join_cluster)', who: 'you' } as const]),
  ];
  const ended = inv?.status === 'revoked' || inv?.status === 'expired';
  let current = false;
  return steps.map((s) => {
    if (done[s.id]) return { ...s, state: 'done' };
    if (ended) return { ...s, state: 'ended' };
    if (current) return { ...s, state: 'todo' };
    current = true;
    if (s.id === 'checks' && inv?.checks && !inv.checks.passed) return { ...s, state: 'failed' };
    if (s.id === 'ask' && al?.state === 'removed') return { ...s, state: 'failed' };
    return { ...s, state: s.who === 'you' ? 'now' : 'waiting' };
  });
}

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
