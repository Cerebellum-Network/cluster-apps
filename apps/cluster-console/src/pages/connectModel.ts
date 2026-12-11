import type { ChecksRun, JoinStageName, ProviderInvite } from '~/api/join';
import { shortKey } from '~/format';

import { managerAdds } from './joinModel';

/**
 * The provider's "Connect a machine" page (T30), as three steps: set up a node
 * (one command, then the checks), sign in (already done: the page needs a
 * session), start earning (the cluster covers the fees and the deposit, the
 * provider's wallet confirms the registration once, the cluster adds the
 * node). Everything here is read from what the backend says of the wallet's
 * invite; the page only adds what it is doing itself (checking, signing).
 */

/** wait: not yet; run: under way; act: needs the provider; ok: done; fail: to fix. */
export type RowState = 'wait' | 'run' | 'act' | 'ok' | 'fail';

export interface Row {
  key: string;
  title: string;
  /** What the row does, or once known what came of it. */
  detail: string;
  state: RowState;
  /** On a failed row: what to do about it. */
  fix?: string;
}

/** setup: the command and the checks; earn: start earning; done: the node is in; ended: revoked or expired. */
export type Phase = 'setup' | 'earn' | 'done' | 'ended';

export type StepState = 'done' | 'now' | 'later';

export interface ConnectView {
  phase: Phase;
  /** Set up a node, sign in, start earning. */
  steps: [StepState, StepState, StepState];
  /** The node's short name: its key, shortened. */
  name: string;
  /** The machine and the checks from outside. */
  setup: Row[];
  checksPassed: boolean;
  /** Fees, registration, deposit, joining. */
  earn: Row[];
  /** The provider's wallet must confirm now: registration, or with join_cluster joining. */
  confirm: 'register' | 'join' | null;
}

export interface PageState {
  /** The wallet holds what registering costs (the cluster's fees arrived). */
  feesReady: boolean;
  /** The page is running the checks now. */
  checking: boolean;
  /** The wallet is asked to confirm, or the transaction is on its way. */
  signing: boolean;
  /** The machine reported moments ago, so its node may still be starting (see mayBeStarting). */
  starting?: boolean;
  /** The node deposit, in words ("10 CERE"), once read from the chain. */
  deposit?: string;
}

const REGISTERED: JoinStageName[] = ['created', 'staked', 'joined', 'leaving', 'left'];
const STAKED: JoinStageName[] = ['staked', 'joined', 'leaving', 'left'];
const MEMBER: JoinStageName[] = ['joined', 'leaving', 'left'];

/** The checks from outside, in the order a provider fixes them, in a provider's words. */
const CHECKS: { name: string; title: string; todo: string; fix: string }[] = [
  {
    name: 'address',
    title: 'Public address',
    todo: 'The address the machine reported is public and is its own.',
    fix: 'Report the machine’s public IP or DNS name, not a private one, then run the command again.',
  },
  {
    name: 'node_info',
    title: 'Node',
    todo: 'The node answers on its HTTP port with this machine’s key.',
    fix: 'Start the node on the machine, and open its HTTP port in the firewall or router.',
  },
  {
    name: 'grpc_port',
    title: 'gRPC port',
    todo: 'The cluster reaches the node’s gRPC port.',
    fix: 'Open the gRPC port in the firewall or router. The node must be running.',
  },
  {
    name: 'p2p_tls',
    title: 'P2P port',
    todo: 'The node’s P2P port speaks TLS with this machine’s key.',
    fix: 'Open the P2P port in the firewall or router. The node must be running with the key the command made.',
  },
  {
    name: 'gpu_health',
    title: 'GPU',
    todo: 'The GPU answers inside a container.',
    fix: 'Check the NVIDIA driver and that containers can see the GPU, then run the command again.',
  },
  {
    name: 'node_key_free',
    title: 'Node key',
    todo: 'No other node on the blockchain uses this key.',
    fix: 'This key is another node’s. Run the command on a fresh machine: it makes a new key.',
  },
  {
    name: 'wallet_funds',
    title: 'Fees',
    todo: 'Your wallet can pay what registering costs, or the cluster covers it.',
    fix: 'The cluster sends the fees when you start earning. If this stays, tell the cluster’s team.',
  },
];

const gb = (mb: number) => Math.round(mb / 1024);

/** The machine row: what it reported, or that the page waits for the command. */
function machineRow(inv: ProviderInvite | null): Row {
  const m = inv?.machine;
  if (!m)
    return {
      key: 'machine',
      title: 'Machine',
      detail: 'Waiting for the command. This page updates by itself.',
      state: 'wait',
    };
  const hw = m.report.hardware;
  const parts = [
    m.report.host,
    hw && `${hw.cpus} cores`,
    hw && hw.memory_mb > 0 && `${gb(hw.memory_mb)} GB memory`,
    hw && `${hw.disk_free_gb} GB free`,
    hw?.gpus?.length && hw.gpus.join(', '),
  ].filter(Boolean);
  const version = m.report.node_version ? ` Node ${m.report.node_version}.` : '';
  const detail = `${parts.join(' · ')}. Node key ${shortKey(m.node_key)}.${version}`;
  // What the machine says is wrong (an agent down, the node not answering yet).
  const notes = m.report.problems?.length ? `The machine reports: ${m.report.problems.join('; ')}.` : undefined;
  if (!m.online)
    return {
      key: 'machine',
      title: 'Machine',
      detail: `${detail} It stopped reporting.`,
      state: 'fail',
      fix: 'Is the machine on? Start the command again: it keeps the same key.',
    };
  return { key: 'machine', title: 'Machine', detail, state: 'ok', fix: notes };
}

/** The checks' rows: those that ran, in a fixed order, with a fix on each that did not pass. */
/** The checks that dial the node itself: while it starts, they fail without anything to fix. */
const NODE_CHECKS = new Set(['node_info', 'grpc_port', 'p2p_tls']);

function checkRows(run: ChecksRun | undefined, reported: boolean, checking: boolean, starting: boolean): Row[] {
  const results = new Map((run?.results ?? []).map((r) => [r.name, r]));
  let running = checking;
  return CHECKS.filter((c) => c.name !== 'gpu_health' || results.has(c.name)).map((c) => {
    const r = results.get(c.name);
    if (checking || !r) {
      // While a run is under way, the first row spins and the rest wait.
      const state: RowState = running && reported ? 'run' : 'wait';
      running = false;
      return { key: c.name, title: c.title, detail: c.todo, state };
    }
    if (r.status === 'pass') return { key: c.name, title: c.title, detail: sentence(r.detail), state: 'ok' };
    if (starting && NODE_CHECKS.has(c.name))
      return {
        key: c.name,
        title: c.title,
        detail: 'Waiting for the node to start. Checking again in 20 seconds.',
        state: 'wait',
      };
    if (r.status === 'unknown')
      return {
        key: c.name,
        title: c.title,
        detail: sentence(r.detail) || 'Could not be checked.',
        state: 'fail',
        fix: 'The cluster could not check this just now. Check again in a minute.',
      };
    return { key: c.name, title: c.title, detail: sentence(r.detail), state: 'fail', fix: c.fix };
  });
}

/** The backend's details are lower-case fragments: make each a sentence. */
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/\.?$/, '.') : '');

/** The view of the page for the wallet's invite (null before it has one). */
export function connectView(inv: ProviderInvite | null, page: PageState): ConnectView {
  const stage = inv?.join?.stage ?? 'none';
  const key = inv?.machine?.node_key ?? inv?.join_code?.node_key ?? null;
  const name = key ? `node ${shortKey(key)}` : 'your node';
  const setup = [machineRow(inv), ...checkRows(inv?.checks, !!inv?.machine, page.checking, !!page.starting)];
  const checksPassed = !!inv?.checks?.passed && !page.checking;
  const registered = REGISTERED.includes(stage);
  const adds = managerAdds(inv);

  const ended = inv?.status === 'revoked' || inv?.status === 'expired';
  const member = MEMBER.includes(stage) && stage !== 'left';
  const phase: Phase = ended
    ? 'ended'
    : member
      ? 'done'
      : checksPassed || registered || !!inv?.allowlist
        ? 'earn'
        : 'setup';

  const fees: Row = {
    key: 'fees',
    title: 'Fees',
    detail: 'The cluster sends your wallet what registering costs.',
    state: 'wait',
  };
  if (registered || page.feesReady) Object.assign(fees, { detail: 'Covered by the cluster.', state: 'ok' });
  else if (inv?.allowlist) fees.state = 'run';

  const register: Row = {
    key: 'register',
    title: 'Register on the blockchain',
    detail: `Your wallet asks you to confirm once: ${name} is registered as yours.`,
    state: 'wait',
  };
  if (registered) Object.assign(register, { detail: `${cap(name)} is registered as yours.`, state: 'ok' });
  else if (page.signing) register.state = 'run';
  else if (page.feesReady && phase === 'earn') register.state = 'act';

  const deposit: Row = {
    key: 'deposit',
    title: 'Deposit',
    detail: `The cluster puts down the ${page.deposit ? page.deposit + ' ' : ''}deposit for ${name}. It costs you nothing.`,
    state: 'wait',
  };
  if (STAKED.includes(stage)) Object.assign(deposit, { detail: 'Put down by the cluster.', state: 'ok' });
  else if (registered) deposit.state = 'run';

  const join: Row = {
    key: 'join',
    title: 'Join the cluster',
    detail: adds ? 'The cluster adds it.' : 'Your wallet asks you to confirm joining.',
    state: 'wait',
  };
  if (MEMBER.includes(stage))
    Object.assign(join, { detail: `${cap(name)} is a member of ${clusterName(inv)}.`, state: 'ok' });
  else if (STAKED.includes(stage)) {
    if (adds) join.state = 'run';
    else if (inv?.allowlist?.state === 'added') join.state = page.signing ? 'run' : 'act';
  }

  const confirm = register.state === 'act' ? 'register' : join.state === 'act' ? 'join' : null;
  const steps: ConnectView['steps'] = [
    phase === 'setup' ? 'now' : 'done',
    'done',
    phase === 'done' ? 'done' : phase === 'earn' ? 'now' : 'later',
  ];
  return { phase, steps, name, setup, checksPassed, earn: [fees, register, deposit, join], confirm };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The cluster's name, else its id. */
export const clusterName = (inv: ProviderInvite | null) =>
  inv ? inv.cluster.name || `cluster ${shortKey(inv.cluster.id.replace(/^0x/, ''))}` : 'the cluster';

/** The command for the machine: the configured template with the code, the backend and the cluster filled in. */
export const installCommand = (template: string, code: string, backend: string, cluster: string) =>
  template.split('{code}').join(code).split('{backend}').join(backend).split('{cluster}').join(cluster);

/** How often the page checks a machine again after a failed run: the backend's MACHINE_CHECK_EVERY default. */
export const RECHECK_EVERY_MS = 20_000;
/** How long after its first report a machine's node may still be starting: it connects to the blockchain first. */
export const STARTING_FOR_MS = 3 * 60_000;

/**
 * Whether the checks are due: the machine reported and has not been checked, or reported again
 * since a failed run, or a failed run is older than RECHECK_EVERY_MS. The last keeps the page
 * moving while the node starts, instead of waiting a minute for the next heartbeat.
 */
export function checksDue(inv: ProviderInvite | null | undefined, now: number): boolean {
  const m = inv?.machine;
  const last = inv?.checks;
  if (!m || !m.online) return false;
  if (!last || last.node_key !== m.node_key) return true;
  if (last.passed) return false;
  return m.last_report_at > last.checked_at || now - Date.parse(last.checked_at) >= RECHECK_EVERY_MS;
}

/** Whether a failed run may only mean the node is still starting: the machine first reported moments ago. */
export function mayBeStarting(inv: ProviderInvite | null | undefined, now: number): boolean {
  const m = inv?.machine;
  const last = inv?.checks;
  return !!m && m.online && !!last && !last.passed && now - Date.parse(m.registered_at) < STARTING_FOR_MS;
}
