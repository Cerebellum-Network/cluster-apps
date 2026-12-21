import type { CheckResult, ChecksRun, JoinStageName, Machine, ProviderInvite } from '~/api/join';
import { shortKey } from '~/format';

/**
 * The provider's "Connect a machine" page (T30), as three steps: set up a node
 * (one command, then the checks; no account needed), sign in (the wallet takes
 * the invite and signs the registration), start earning (the cluster covers
 * the fees and the deposit and adds the node). Everything here is read from
 * what the backend says of the invite; the page only adds what it is doing
 * itself (checking, signing).
 */

/** wait: not yet; run: under way; act: needs the provider; ok: done; fail: to fix; none: nothing to check here. */
export type RowState = 'wait' | 'run' | 'act' | 'ok' | 'fail' | 'none';

export interface Row {
  key: string;
  title: string;
  /** What the row does, or once known what came of it. */
  detail: string;
  state: RowState;
  /** On a failed row: what to do about it. */
  fix?: string;
}

/**
 * setup: the command and the checks; signin: the machine passed, nobody has
 * signed in; earn: start earning; done: the node is in; ended: revoked or
 * expired.
 */
export type Phase = 'setup' | 'signin' | 'earn' | 'done' | 'ended';

export type StepState = 'done' | 'now' | 'later';

export interface ConnectView {
  phase: Phase;
  /** Set up a node, sign in, start earning. */
  steps: [StepState, StepState, StepState];
  /** The machine's name. */
  name: string;
  /** The machine and the checks from outside. */
  setup: Row[];
  checksPassed: boolean;
  /** Fees, registration, deposit, joining. */
  earn: Row[];
  /** The cluster has not kept this machine a place yet: ask for it, once, by itself. Without one no deposit comes. */
  needsPlace: boolean;
  /**
   * The place ran out (expired, or withdrawn) or could not be had: only the provider asks again, at
   * "Start earning" or on the deposit's row, as an invite may ask only a few times.
   */
  askAgain: boolean;
  /** The registration can be sent now. */
  confirm: 'register' | null;
}

export interface PageState {
  signedIn: boolean;
  /** What the wallet can spend, in the smallest unit; null before it is read. */
  spendable: bigint | null;
  /** The registration was signed at sign-in, so the wallet is not asked again. */
  presigned?: boolean;
  /** The registration was sent; the backend has not read it from the chain yet. */
  sent?: boolean;
  /** The page is running the checks now. */
  checking: boolean;
  /** The wallet is asked to confirm, or the transaction is on its way. */
  signing: boolean;
  /** The machine reported moments ago, so its node may still be starting (see mayBeStarting). */
  starting?: boolean;
  /** The node deposit, in words ("10 CERE"), once read from the chain. */
  deposit?: string;
  /** The last request for a place failed: why, and whether asking again can help. */
  place?: { error: string; final: boolean };
  /** An amount of the smallest unit in words. */
  words: (planck: bigint) => string;
}

const REGISTERED: JoinStageName[] = ['created', 'staked', 'joined', 'leaving', 'left'];
const STAKED: JoinStageName[] = ['staked', 'joined', 'leaving', 'left'];
const MEMBER: JoinStageName[] = ['joined', 'leaving', 'left'];

/** What a machine is called: its own host name, else its node key, shortened. */
export const machineName = (m: Machine | undefined, fallback = 'your machine') =>
  m ? m.report.name || `node ${shortKey(m.node_key)}` : fallback;

const samePorts = (a: Record<string, number> = {}, b: Record<string, number> = {}) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/** The run is of this machine, at the host and ports it reports now: those are what create_node registers. */
const isCurrent = (run: ChecksRun, m: Machine) =>
  run.node_key === m.node_key && run.host === (m.report.host ?? '') && samePorts(run.ports, m.report.ports);

export const passedChecks = (inv: ProviderInvite | null | undefined): boolean =>
  !!inv?.machine && !!inv.checks?.passed && isCurrent(inv.checks, inv.machine);

/** The checks from outside: what to do about each that fails. */
const FIXES: Record<string, string> = {
  address: 'Give the machine a public IP or DNS name, not a private one, then run the command again.',
  node_info: 'Start the node on the machine, and open its HTTP port in the firewall or router.',
  grpc_port: 'Open the gRPC port in the firewall or router. Nothing to reinstall.',
  p2p_tls: 'Open the P2P port in the firewall or router. Nothing to reinstall.',
  gpu_health: 'Check the NVIDIA driver and that containers can see the GPU, then run the command again.',
  node_key_free: 'This key is another node’s. Run the command on a fresh machine: it makes a new key.',
  wallet_funds: 'Put this amount on your wallet, then check again.',
};

/** The checks that dial the node itself: while it starts, they fail without anything to fix. */
const NODE_CHECKS = new Set(['node_info', 'grpc_port', 'p2p_tls']);

/** The rows the checks from outside fill, in the order a provider fixes them. */
const NETWORK = ['address', 'grpc_port', 'p2p_tls'];
const NODE = ['node_info', 'node_key_free'];

const gb = (mb: number) => Math.round(mb / 1024);
const tb = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(1).replace(/\.0$/, '')} TB` : `${g} GB`);

/** The backend's details are lower-case fragments: make each a sentence. */
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/\.?$/, '.') : '');

/** The row of one or more checks: passed with all of them, else every one that did not, with its fix. */
function checkRow(
  row: { key: string; title: string; todo: string; ok: (m: Machine, run: ChecksRun) => string },
  names: string[],
  inv: ProviderInvite | null,
  page: PageState,
): Row {
  const m = inv?.machine;
  // A machine that moved is checked again; what its last run said stays on screen until then.
  const run = m && inv?.checks?.node_key === m.node_key ? inv.checks : undefined;
  const base = { key: row.key, title: row.title };
  const results = names.map((n) => run?.results.find((r) => r.name === n)).filter((r): r is CheckResult => !!r);
  if (!m || !run || results.length === 0)
    return { ...base, detail: row.todo, state: m && page.checking ? 'run' : 'wait' };
  const bad = results.filter((r) => r.status !== 'pass');
  if (bad.length === 0) return { ...base, detail: row.ok(m, run), state: 'ok' };
  if (page.starting && bad.every((r) => NODE_CHECKS.has(r.name)))
    return {
      ...base,
      detail: 'Waiting for the node to start. This page checks again every 20 seconds.',
      state: page.checking ? 'run' : 'wait',
    };
  const failed = bad.filter((r) => r.status === 'fail');
  return {
    ...base,
    detail: bad.map((r) => sentence(r.detail) || 'Could not be checked.').join(' '),
    // While a recheck runs, what was wrong and how to fix it stay readable.
    state: page.checking ? 'run' : 'fail',
    fix: failed.length
      ? failed.map((r) => FIXES[r.name] ?? 'Ask the cluster’s team about this check.').join(' ')
      : 'The cluster could not check this just now. It checks again in a minute.',
  };
}

/** Every row of the set-up step, always all of them. */
function setupRows(inv: ProviderInvite | null, page: PageState): Row[] {
  const m = inv?.machine;
  const hw = m?.report.hardware;
  const gpu = hw?.gpus?.length ? hw.gpus.join(', ') : '';

  const system: Row = { key: 'system', title: 'System', detail: 'Operating system, CPU and memory.', state: 'wait' };
  if (!m) system.detail = 'Waiting for the command. This page updates by itself.';
  else {
    const parts = [hw && `${hw.cpus} cores`, hw && hw.memory_mb > 0 && `${gb(hw.memory_mb)} GB memory`].filter(Boolean);
    system.detail = `${parts.length ? parts.join(', ') : 'Reported'}. Node key ${shortKey(m.node_key)}.`;
    if (m.online) {
      system.state = 'ok';
      // What the machine says of itself (little free disk, an agent down).
      if (m.report.problems?.length) system.fix = `The machine reports: ${m.report.problems.join('; ')}.`;
    } else {
      system.state = 'fail';
      system.detail += ' It stopped reporting.';
      system.fix = 'Is the machine on? Run the same command again: it keeps its key.';
    }
  }

  const gpuRow: Row = { key: 'gpu', title: 'GPU', detail: 'The GPU, its memory and its driver.', state: 'wait' };
  const health = checkRow(
    { key: 'gpu', title: 'GPU', todo: gpuRow.detail, ok: () => sentence(gpu || 'the GPU answers inside a container') },
    ['gpu_health'],
    inv,
    page,
  );
  if (inv?.checks?.results.some((r) => r.name === 'gpu_health')) Object.assign(gpuRow, health);
  else if (gpu) Object.assign(gpuRow, { detail: sentence(gpu), state: 'ok' });
  else if (m) Object.assign(gpuRow, { detail: 'No GPU found: the machine runs without inference.', state: 'none' });

  const disk: Row = { key: 'disk', title: 'Disk', detail: 'Free space.', state: 'wait' };
  if (m && hw) Object.assign(disk, { detail: `${tb(hw.disk_free_gb)} free.`, state: 'ok' });

  const rows = [
    system,
    gpuRow,
    disk,
    checkRow(
      {
        key: 'network',
        title: 'Network',
        todo: 'A public address and open ports, checked from outside.',
        ok: (mc, run) => `${mc.report.host || run.address} is public and the node’s ports are open.`,
      },
      NETWORK,
      inv,
      page,
    ),
    checkRow(
      {
        key: 'node',
        title: 'Node',
        todo: 'Starts once the command has checked the machine.',
        ok: (mc) =>
          `Node${mc.report.node_version ? ` ${mc.report.node_version}` : ''} is running and reporting to the cluster.`,
      },
      NODE,
      inv,
      page,
    ),
    // The cluster sends no test work yet: said as it is, not shown as passed.
    {
      key: 'inference',
      title: 'Inference',
      detail: m && !gpu ? 'Needs a GPU.' : 'On machines with a GPU. The cluster does not test this yet.',
      state: 'none',
    },
    { key: 'sandboxes', title: 'Sandboxes', detail: 'The cluster does not test this yet.', state: 'none' },
    { key: 'storage', title: 'Storage', detail: 'The cluster does not test this yet.', state: 'none' },
  ] satisfies Row[];

  // The wallet is asked about only where it pays itself; what does not pass is never hidden.
  const funds = inv?.checks?.results.find((r) => r.name === 'wallet_funds');
  if (funds && funds.status !== 'pass')
    rows.push(checkRow({ key: 'wallet', title: 'Your wallet', todo: '', ok: () => '' }, ['wallet_funds'], inv, page));
  return rows;
}

/**
 * Why a machine whose place ran out cannot ask for it again yet: the backend takes a request only from a
 * machine whose latest checks passed, at the host and ports it reports now.
 */
function recheckText(inv: ProviderInvite | null, name: string): string {
  const failed = inv?.checks?.results.find((r) => r.status !== 'pass');
  const why =
    inv?.machine && inv.checks && !isCurrent(inv.checks, inv.machine)
      ? `${cap(name)} reports another address or ports than the ones its checks passed at.`
      : failed
        ? [sentence(failed.detail), FIXES[failed.name]].filter(Boolean).join(' ')
        : '';
  return `The place the cluster kept for ${name} ran out, and ${name} has to pass its checks again before you can ask for it.${why ? ` ${why}` : ''}`;
}

/** The view of the page for an invite (null before there is one). */
export function connectView(inv: ProviderInvite | null, page: PageState): ConnectView {
  const stage = inv?.join?.stage ?? 'none';
  const name = machineName(inv?.machine);
  const checksPassed = passedChecks(inv);
  const registered = REGISTERED.includes(stage);

  const ended = inv?.status === 'revoked' || inv?.status === 'expired';
  const member = MEMBER.includes(stage) && stage !== 'left';
  let phase: Phase = 'setup';
  if (ended) phase = 'ended';
  else if (member) phase = 'done';
  // A link some wallet has claimed says nothing more until that wallet signs in.
  else if (inv && !page.signedIn && (checksPassed || inv.status !== 'open')) phase = 'signin';
  else if (registered || checksPassed) phase = 'earn';

  const al = inv?.allowlist;
  // A place the cluster still keeps; a removed one ran out, was withdrawn, or ended with the invite.
  const kept = !!al && al.state !== 'removed';
  const lapsed = al?.state === 'removed' && (al.reason === 'expired' || al.reason === 'withdrawn');
  const staked = STAKED.includes(stage);
  // A place can also run out after the cluster put the deposit down (it could not add the node in time): the
  // provider asks again then too, and the new request takes that deposit over. A node that joined never asks.
  const askAgain =
    phase === 'earn' &&
    checksPassed &&
    !MEMBER.includes(stage) &&
    (lapsed || (!kept && !!page.place)) &&
    !page.place?.final;
  // Why the cluster has not moved, on the row it is at: the fees, the deposit or the join.
  const note = kept && al.note ? ` ${sentence(al.note)}` : '';
  // Where the join stopped once the cluster keeps no place: shown on the deposit's row, or on the join's once
  // the deposit is down, so a lapsed place never leaves a row spinning with nothing to do.
  let stopped: Pick<Row, 'detail' | 'state'> | null = null;
  if (page.place?.final && !kept) stopped = { detail: page.place.error, state: 'fail' };
  else if (askAgain)
    stopped = {
      detail: lapsed
        ? staked
          ? `The place the cluster kept for ${name} ran out before the cluster added it. Ask for it again: the deposit stays.`
          : `The place the cluster kept for ${name} ran out before the deposit was put down. Ask for it again.`
        : `The cluster could not keep ${name} a place: ${(page.place?.error ?? '').replace(/\.?$/, '.')}`,
      state: 'act',
    };
  else if (lapsed && phase === 'earn' && !checksPassed && !MEMBER.includes(stage))
    stopped = { detail: recheckText(inv, name), state: 'fail' };

  const { fees, feesReady } = feesRow(inv, page, registered);
  if (note && fees.state !== 'ok') fees.detail += note;

  const register: Row = {
    key: 'register',
    title: 'Register on the blockchain',
    detail: page.sent
      ? `Waiting for the blockchain to confirm that ${name} is yours.`
      : page.presigned
        ? `We register ${name} as yours. You confirmed it when you signed in.`
        : `Your wallet asks you to confirm once: ${name} is registered as yours.`,
    state: 'wait',
  };
  if (registered) Object.assign(register, { detail: `${cap(name)} is registered as yours.`, state: 'ok' });
  else if (page.signing) register.state = 'run';
  else if (feesReady && phase === 'earn' && kept) register.state = 'act';

  const deposit: Row = {
    key: 'deposit',
    title: 'Deposit',
    detail: `The cluster puts down the ${page.deposit ? page.deposit + ' ' : ''}deposit for ${name}. It costs you nothing.`,
    state: 'wait',
  };
  if (staked) Object.assign(deposit, { detail: 'Put down by the cluster.', state: 'ok' });
  else if (stopped) Object.assign(deposit, stopped);
  else {
    if (registered) deposit.state = 'run';
    if (fees.state === 'ok') deposit.detail += note;
  }

  const join: Row = { key: 'join', title: 'Join the cluster', detail: 'The cluster adds it.', state: 'wait' };
  if (MEMBER.includes(stage))
    Object.assign(join, { detail: `${cap(name)} is a member of ${clusterName(inv)}.`, state: 'ok' });
  else if (staked && stopped) Object.assign(join, stopped);
  else if (staked) Object.assign(join, { detail: join.detail + note, state: 'run' });

  const signIn: StepState = page.signedIn ? 'done' : phase === 'signin' ? 'now' : 'later';
  const steps: ConnectView['steps'] = [
    phase === 'setup' ? 'now' : 'done',
    signIn,
    phase === 'done' ? 'done' : phase === 'earn' ? 'now' : 'later',
  ];
  return {
    phase,
    steps,
    name,
    setup: setupRows(inv, page),
    checksPassed,
    earn: [fees, register, deposit, join],
    needsPlace: phase === 'earn' && checksPassed && !al && !staked,
    askAgain,
    confirm: register.state === 'act' ? 'register' : null,
  };
}

/** The fees' row, and whether the wallet can register now. Who pays is said as it is. */
function feesRow(inv: ProviderInvite | null, page: PageState, registered: boolean): { fees: Row; feesReady: boolean } {
  const row = { key: 'fees', title: 'Fees' };
  const f = inv?.fees;
  // Without a sponsor the checks have already asked the wallet for the deposit and the fees.
  if (!f) return { fees: { ...row, detail: 'Your wallet pays them.', state: 'ok' }, feesReady: true };
  const needed = BigInt(f.needed);
  const ready = page.spendable !== null && page.spendable >= needed;
  if (f.sent && (ready || registered))
    return { fees: { ...row, detail: 'Covered by the cluster.', state: 'ok' }, feesReady: ready };
  if (ready || registered)
    return {
      fees: {
        ...row,
        detail: `About ${page.words(needed)} from your wallet: it already holds enough, so the cluster sends none.`,
        state: 'ok',
      },
      feesReady: ready,
    };
  return {
    fees: {
      ...row,
      detail: 'The cluster sends your wallet what registering costs.',
      state: inv?.allowlist ? 'run' : 'wait',
    },
    feesReady: false,
  };
}

/** A name at the start of a sentence: a machine's own name stays as it is written. */
export const cap = (s: string) => (/^(your|node|the) /.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** The cluster's name, else its id. */
export const clusterName = (inv: ProviderInvite | null) =>
  inv ? inv.cluster.name || `cluster ${shortKey(inv.cluster.id.replace(/^0x/, ''))}` : 'the cluster';

/** Why a machine's page is over: who ended it decides the words. */
export function endedText(inv: ProviderInvite): { title: string; body: string } {
  const name = machineName(inv.machine, 'the machine');
  if (inv.status === 'expired')
    return { title: 'This link has expired', body: 'Ask the cluster’s team for a new one, then run its command.' };
  const al = inv.allowlist;
  const deposit = al?.reclaimed_at
    ? ' Its deposit went back to the cluster.'
    : al?.reclaim_note
      ? ` Its deposit is going back to the cluster: ${al.reclaim_note}.`
      : '';
  if (inv.left_at)
    return {
      title: `You took ${name} out of the cluster`,
      body: `It gets no new work. Work it already did is still verified and paid.${deposit}`,
    };
  return { title: `The cluster removed ${name}`, body: `It is no longer in the cluster.${deposit}` };
}

/** The command for the machine: the configured template with the code, the backend and the cluster filled in. */
export const installCommand = (template: string, code: string, backend: string, cluster: string) =>
  template.split('{code}').join(code).split('{backend}').join(backend).split('{cluster}').join(cluster);

/** How often the page checks a machine again after a failed run: the backend's MACHINE_CHECK_EVERY default. */
export const RECHECK_EVERY_MS = 20_000;
/** How long after its first report a machine's node may still be starting: it connects to the blockchain first. */
export const STARTING_FOR_MS = 3 * 60_000;

/**
 * Whether the checks are due: the machine reported and has not been checked, moved since it was,
 * reported again since a failed run, or a failed run is older than RECHECK_EVERY_MS. The last keeps
 * the page moving while the node starts, instead of waiting a minute for the next heartbeat. A run
 * made before sign-in where the wallet pays itself did not ask the wallet: it is made again.
 */
export function checksDue(inv: ProviderInvite | null | undefined, now: number, signedIn = true): boolean {
  const m = inv?.machine;
  const last = inv?.checks;
  if (!m || !m.online) return false;
  if (!last || !isCurrent(last, m)) return true;
  if (last.passed) return signedIn && !last.results.some((r) => r.name === 'wallet_funds');
  return (
    Date.parse(m.last_report_at) > Date.parse(last.checked_at) || now - Date.parse(last.checked_at) >= RECHECK_EVERY_MS
  );
}

/** Whether a failed run may only mean the node is still starting: the machine first reported moments ago. */
export function mayBeStarting(inv: ProviderInvite | null | undefined, now: number): boolean {
  const m = inv?.machine;
  const last = inv?.checks;
  return !!m && m.online && !!last && !last.passed && now - Date.parse(m.registered_at) < STARTING_FOR_MS;
}
