import { describe, expect, it } from 'vitest';

import type { CheckResult, ChecksRun, Machine, ProviderInvite } from '~/api/join';

import {
  cap,
  checksDue,
  connectView,
  endedText,
  installCommand,
  machineName,
  mayBeStarting,
  passedChecks,
  type PageState,
  type Row,
} from './connectModel';

const KEY = '7d1746d31cde682bc5f0a409ede5c2740347448238f862e28aa5b42b056b464b';
const PORTS = { http: 8080, grpc: 9090, p2p: 9070 };
/** An invite link nobody has claimed. */
const link: ProviderInvite = {
  id: 'i1',
  status: 'open',
  expires_at: '2026-12-17T00:00:00Z',
  claimed_at: null,
  revoked_at: null,
  join_code: null,
  cluster: { id: 'ce1eaa', name: '' },
  join: null,
};
const mine: ProviderInvite = { ...link, status: 'machine_registered', claimed_at: '2026-12-10T00:00:00Z' };
const machine = (p: Partial<Machine['report']> = {}, online = true): Machine => ({
  node_key: KEY,
  registered_at: '2026-12-10T00:00:00Z',
  last_report_at: '2026-12-10T00:10:00Z',
  skew_ms: 0,
  reports: 3,
  stage: 'started',
  online,
  report: {
    v: 1,
    cluster: 'ce1eaa',
    node_key: KEY,
    sent_at: '',
    stage: 'started',
    mode: 'storage',
    installer: 't30-machine-0.1',
    name: 'rhein-02',
    host: '203.0.113.7',
    ports: PORTS,
    hardware: { cpus: 12, memory_mb: 65536, disk_free_gb: 1800 },
    ...p,
  },
});
const pass = (name: string): CheckResult => ({ name, status: 'pass', detail: `${name} is fine`, ms: 1 });
const fail = (name: string): CheckResult => ({ name, status: 'fail', detail: `${name} failed`, ms: 1 });
const ALL = ['address', 'node_info', 'grpc_port', 'p2p_tls', 'node_key_free', 'wallet_funds'];
const checks = (results: CheckResult[], p: Partial<ChecksRun> = {}): ChecksRun => ({
  checked_at: '2026-12-10T00:11:00Z',
  node_key: KEY,
  host: '203.0.113.7',
  ports: PORTS,
  address: '203.0.113.7',
  passed: results.every((r) => r.status === 'pass'),
  results,
  ...p,
});
const al = (state: 'requested' | 'added' | 'removed') => ({
  node_key: KEY,
  state,
  reason: null,
  requests: 1,
  requested_at: '',
  added_at: null,
  added_in: null,
  removed_at: null,
  removed_in: null,
  note: '',
});
const stage = (s: NonNullable<ProviderInvite['join']>['stage']) => ({
  stage: s,
  since: 1,
  read_in: 1,
  stash: null,
  updated_at: '',
});
const page = (p: Partial<PageState> = {}): PageState => ({
  signedIn: true,
  spendable: 0n,
  checking: false,
  signing: false,
  words: (n) => `${n} CERE`,
  ...p,
});
const out = page({ signedIn: false });
const states = (rows: Row[]) => Object.fromEntries(rows.map((r) => [r.key, r.state]));
const row = (rows: Row[], key: string) => rows.find((r) => r.key === key)!;
const ROWS = ['system', 'gpu', 'disk', 'network', 'node', 'inference', 'sandboxes', 'storage'];

describe('the steps', () => {
  it('sets the machine up first, signed out, then signs in, then earns', () => {
    expect(connectView(link, out)).toMatchObject({ phase: 'setup', steps: ['now', 'later', 'later'] });
    const passed = { ...link, machine: machine(), checks: checks(ALL.map(pass)) };
    expect(connectView(passed, out)).toMatchObject({ phase: 'signin', steps: ['done', 'now', 'later'] });
    expect(connectView({ ...passed, status: 'machine_registered' }, page())).toMatchObject({
      phase: 'earn',
      steps: ['done', 'done', 'now'],
    });
  });

  it('asks for the wallet that took a link when the link is taken', () => {
    expect(connectView({ ...link, status: 'claimed' }, out).phase).toBe('signin');
  });

  it('is already signed in for the next machine', () => {
    expect(connectView({ ...mine, status: 'claimed' }, page())).toMatchObject({
      phase: 'setup',
      steps: ['now', 'done', 'later'],
    });
  });

  it('ends on a revoked or expired invite, even for a member', () => {
    expect(connectView({ ...mine, status: 'revoked', machine: machine(), join: stage('joined') }, page()).phase).toBe(
      'ended',
    );
    expect(connectView({ ...link, status: 'expired' }, out).phase).toBe('ended');
  });
});

describe('the checks', () => {
  it('always shows every row, waiting before the machine reports', () => {
    const v = connectView(link, out).setup;
    expect(v.map((r) => r.key)).toEqual(ROWS);
    expect(states(v)).toMatchObject({ system: 'wait', gpu: 'wait', disk: 'wait', network: 'wait', node: 'wait' });
    expect(v[0].detail).toMatch(/Waiting for the command/);
  });

  it('never shows as passed what the cluster does not test', () => {
    const v = connectView({ ...mine, machine: machine(), checks: checks(ALL.map(pass)) }, page()).setup;
    expect(v.map((r) => r.key)).toEqual(ROWS);
    expect(states(v)).toEqual({
      system: 'ok',
      gpu: 'none',
      disk: 'ok',
      network: 'ok',
      node: 'ok',
      inference: 'none',
      sandboxes: 'none',
      storage: 'none',
    });
    expect(row(v, 'system').detail).toBe('12 cores, 64 GB memory. Node key 7d1746…464b.');
    expect(row(v, 'disk').detail).toBe('1.8 TB free.');
    expect(row(v, 'inference').detail).toBe('Needs a GPU.');
  });

  it('shows the GPU the machine has, and the GPU check when there was one', () => {
    const hardware = { cpus: 8, memory_mb: 0, disk_free_gb: 21, gpus: ['NVIDIA L4 (23034 MiB)'] };
    const m = machine({ hardware });
    expect(row(connectView({ ...mine, machine: m }, page()).setup, 'gpu')).toMatchObject({
      state: 'ok',
      detail: 'NVIDIA L4 (23034 MiB).',
    });
    expect(row(connectView({ ...mine, machine: m }, page()).setup, 'system').detail).not.toContain('memory'); // no figure is better than 0 GB
    const v = connectView({ ...mine, machine: m, checks: checks([fail('gpu_health')]) }, page()).setup;
    expect(row(v, 'gpu')).toMatchObject({ state: 'fail', detail: 'Gpu_health failed.' });
    expect(row(v, 'gpu').fix).toMatch(/NVIDIA/);
  });

  it('says every check of a row that failed, with its fix', () => {
    const results = ALL.map((n) => (n === 'grpc_port' || n === 'p2p_tls' ? fail(n) : pass(n)));
    const v = connectView({ ...mine, machine: machine(), checks: checks(results) }, page());
    expect(v.phase).toBe('setup');
    expect(row(v.setup, 'network')).toMatchObject({ state: 'fail', detail: 'Grpc_port failed. P2p_tls failed.' });
    expect(row(v.setup, 'network').fix).toMatch(/gRPC port.*P2P port/);
    expect(row(v.setup, 'node').state).toBe('ok');
  });

  it('keeps passed rows, and what is wrong with the rest, while it checks again', () => {
    const inv = {
      ...mine,
      machine: machine(),
      checks: checks(ALL.map((n) => (n === 'grpc_port' ? fail(n) : pass(n)))),
    };
    const before = connectView(inv, page()).setup;
    const during = connectView(inv, page({ checking: true })).setup;
    expect(states(during)).toMatchObject({ node: 'ok', network: 'run' });
    expect(row(during, 'network').detail).toBe(row(before, 'network').detail);
    expect(row(during, 'network').fix).toBe(row(before, 'network').fix);
  });

  it('never hides a check that did not pass: the wallet’s shows only then', () => {
    const results = ALL.map((n) => (n === 'wallet_funds' ? fail(n) : pass(n)));
    const v = connectView({ ...mine, machine: machine(), checks: checks(results) }, page());
    expect(v.phase).toBe('setup');
    expect(row(v.setup, 'wallet')).toMatchObject({ state: 'fail', detail: 'Wallet_funds failed.' });
  });

  it('says a check that could not be made is not the machine’s fault', () => {
    const r = { name: 'node_key_free', status: 'unknown', detail: '', ms: 1 };
    const v = connectView({ ...mine, machine: machine(), checks: checks([pass('node_info'), r]) }, page()).setup;
    expect(row(v, 'node')).toMatchObject({ state: 'fail', detail: 'Could not be checked.' });
    expect(row(v, 'node').fix).toMatch(/could not check this just now/);
  });

  it('waits on the node’s own checks while it starts, and still fails the others', () => {
    const inv = {
      ...mine,
      machine: machine(),
      checks: checks([pass('address'), fail('node_info'), fail('grpc_port'), fail('p2p_tls')]),
    };
    const v = connectView(inv, page({ starting: true })).setup;
    expect(states(v)).toMatchObject({ network: 'wait', node: 'wait' });
    expect(row(v, 'node').fix).toBeUndefined();
    const bad = { ...inv, checks: checks([fail('address'), fail('grpc_port')]) };
    expect(row(connectView(bad, page({ starting: true })).setup, 'network').state).toBe('fail');
  });

  it('says a machine that stopped needs looking at, and repeats what the machine reports', () => {
    const off = connectView({ ...mine, machine: machine({}, false) }, page()).setup;
    expect(off[0].state).toBe('fail');
    expect(off[0].fix).toMatch(/keeps its key/);
    const noted = connectView({ ...mine, machine: machine({ problems: ['20 GB of free disk'] }) }, page()).setup;
    expect(noted[0]).toMatchObject({ state: 'ok', fix: 'The machine reports: 20 GB of free disk.' });
  });
});

describe('a machine that moved after it passed', () => {
  const passed = checks(ALL.map(pass));
  it.each([{ host: '203.0.113.8' }, { ports: { ...PORTS, http: 8081 } }, { ports: { http: 8080, grpc: 9090 } }])(
    'is checked again before it can be registered: %j',
    (moved) => {
      const inv = { ...mine, machine: machine(moved), checks: passed, allowlist: al('requested') };
      expect(passedChecks(inv)).toBe(false);
      expect(checksDue(inv, 0)).toBe(true);
      expect(connectView(inv, page({ spendable: 100n }))).toMatchObject({ phase: 'setup', confirm: null });
    },
  );
  it('stays in earn once it is registered: the chain has its address', () => {
    const inv = { ...mine, machine: machine({ host: '203.0.113.8' }), checks: passed, join: stage('created') };
    expect(connectView(inv, page()).phase).toBe('earn');
  });
});

describe('start earning', () => {
  const ready = { ...mine, machine: machine(), checks: checks(ALL.map(pass)), allowlist: al('requested') };
  const fees = { needed: '50', sent: true };

  it('waits for the fees the backend names, however small, then registers once', () => {
    let v = connectView({ ...ready, allowlist: undefined, fees: { ...fees, sent: false } }, page());
    expect(states(v.earn)).toEqual({ fees: 'wait', register: 'wait', deposit: 'wait', join: 'wait' });
    v = connectView({ ...ready, fees }, page({ spendable: 49n }));
    expect(states(v.earn)).toMatchObject({ fees: 'run', register: 'wait' });
    expect(v.confirm).toBeNull();
    v = connectView({ ...ready, fees }, page({ spendable: 50n, deposit: '10 CERE' }));
    expect(states(v.earn)).toMatchObject({ fees: 'ok', register: 'act' });
    expect(v.confirm).toBe('register');
    expect(v.earn[0].detail).toBe('Covered by the cluster.');
    expect(v.earn[2].detail).toContain('the 10 CERE deposit');
    v = connectView({ ...ready, fees }, page({ spendable: 50n, signing: true }));
    expect(states(v.earn).register).toBe('run');
    expect(v.confirm).toBeNull();
  });

  it('does not say the cluster paid when the wallet pays itself', () => {
    const own = connectView({ ...ready, fees: { needed: '50', sent: false } }, page({ spendable: 500n })).earn[0];
    expect(own.state).toBe('ok');
    expect(own.detail).toMatch(/About 50 CERE from your wallet/);
    expect(connectView(ready, page()).earn[0]).toMatchObject({ state: 'ok', detail: 'Your wallet pays them.' });
  });

  it('registers nothing until the cluster keeps a place, and asks for one even once it is registered', () => {
    const none = { ...ready, allowlist: undefined };
    const v = connectView(none, page({ spendable: 500n }));
    expect(v).toMatchObject({ needsPlace: true, confirm: null });
    expect(states(v.earn).register).toBe('wait');
    expect(connectView({ ...none, join: stage('created') }, page()).needsPlace).toBe(true);
    expect(connectView(ready, page()).needsPlace).toBe(false);
    for (const s of ['staked', 'joined'] as const)
      expect(connectView({ ...none, join: stage(s) }, page()).needsPlace).toBe(false);
    expect(connectView({ ...none, checks: checks([fail('node_info')]) }, page()).needsPlace).toBe(false);
  });

  it('asks again for a place that ran out only when the provider does, and never for a revoked one', () => {
    const gone = (reason: string) => ({ ...al('removed'), reason });
    for (const reason of ['expired', 'withdrawn']) {
      for (const at of [undefined, stage('created')]) {
        const v = connectView({ ...ready, allowlist: gone(reason), join: at }, page({ spendable: 500n }));
        expect(v).toMatchObject({ needsPlace: false, askAgain: true, confirm: null });
        expect(row(v.earn, 'deposit')).toMatchObject({ state: 'act', detail: expect.stringMatching(/ran out/) });
        expect(row(v.earn, 'register').state).toBe(at ? 'ok' : 'wait');
      }
    }
    for (const reason of ['revoked', 'joined'])
      expect(connectView({ ...ready, allowlist: gone(reason) }, page()).askAgain).toBe(false);
  });

  it('asks again on the join’s row for a place that ran out after the deposit was put down', () => {
    const gone = { ...al('removed'), reason: 'expired' };
    const v = connectView({ ...ready, allowlist: gone, join: stage('staked') }, page());
    expect(v).toMatchObject({ phase: 'earn', needsPlace: false, askAgain: true, confirm: null });
    expect(states(v.earn)).toMatchObject({ register: 'ok', deposit: 'ok', join: 'act' });
    expect(row(v.earn, 'join').detail).toBe(
      'The place the cluster kept for rhein-02 ran out before the cluster added it. Ask for it again: the deposit stays.',
    );
    // A refusal that cannot change says so on that row, and nothing more is asked.
    const final = connectView(
      { ...ready, allowlist: gone, join: stage('staked') },
      page({ place: { error: 'Ask for a new link.', final: true } }),
    );
    expect(final.askAgain).toBe(false);
    expect(row(final.earn, 'join')).toMatchObject({ state: 'fail', detail: 'Ask for a new link.' });
    // A node that has been a member never asks for a place from here.
    for (const s of ['joined', 'leaving', 'left'] as const)
      expect(connectView({ ...ready, allowlist: gone, join: stage(s) }, page()).askAgain).toBe(false);
  });

  it('says why a place that ran out cannot be asked for again yet, instead of spinning', () => {
    const gone = { ...al('removed'), reason: 'expired' };
    const grpc = checks([...ALL.filter((n) => n !== 'grpc_port').map(pass), fail('grpc_port')]);
    let v = connectView({ ...ready, allowlist: gone, join: stage('created'), checks: grpc }, page());
    expect(v).toMatchObject({ phase: 'earn', askAgain: false });
    expect(row(v.earn, 'deposit')).toEqual({
      key: 'deposit',
      title: 'Deposit',
      state: 'fail',
      detail:
        'The place the cluster kept for rhein-02 ran out, and rhein-02 has to pass its checks again before you can ask for it. ' +
        'Grpc_port failed. Open the gRPC port in the firewall or router. Nothing to reinstall.',
    });
    // Passed, but at an address the machine no longer reports: the deposit's down, so it is the join's row.
    const moved = checks(ALL.map(pass), { host: '203.0.113.8' });
    v = connectView({ ...ready, allowlist: gone, join: stage('staked'), checks: moved }, page());
    expect(states(v.earn)).toMatchObject({ deposit: 'ok', join: 'fail' });
    expect(row(v.earn, 'join').detail).toMatch(
      /reports another address or ports than the ones its checks passed at\.$/,
    );
  });

  it('never offers to ask again once a refusal is final, even for a place that ran out', () => {
    const v = connectView(
      { ...ready, allowlist: { ...al('removed'), reason: 'expired' } },
      page({ place: { error: 'Ask the cluster’s team for a new link.', final: true } }),
    );
    expect(v.askAgain).toBe(false);
    expect(row(v.earn, 'deposit')).toMatchObject({ state: 'fail', detail: 'Ask the cluster’s team for a new link.' });
  });

  it('offers to ask again after a refusal, unless the invite has asked as often as it may', () => {
    const none = { ...ready, allowlist: undefined };
    let v = connectView(none, page({ place: { error: 'the machine has not reported lately', final: false } }));
    expect(v.askAgain).toBe(true);
    expect(row(v.earn, 'deposit')).toMatchObject({
      state: 'act',
      detail: 'The cluster could not keep rhein-02 a place: the machine has not reported lately.',
    });
    v = connectView(none, page({ place: { error: 'Ask for a new link.', final: true } }));
    expect(v.askAgain).toBe(false);
    expect(row(v.earn, 'deposit')).toMatchObject({ state: 'fail', detail: 'Ask for a new link.' });
  });

  it('says why the cluster has not moved, on the row it is at', () => {
    const noted = { ...al('requested'), note: 'waiting for the sponsor' };
    const at = (inv: ProviderInvite, p = page()) =>
      connectView(inv, p)
        .earn.filter((r) => r.detail.includes('Waiting for the sponsor.'))
        .map((r) => r.key);
    expect(at({ ...ready, allowlist: noted, fees: { needed: '50', sent: false } })).toEqual(['fees']);
    expect(at({ ...ready, allowlist: noted, fees })).toEqual(['fees']); // sent, not on the wallet yet
    expect(at({ ...ready, allowlist: noted, fees: { needed: '50', sent: false } }, page({ spendable: 50n }))).toEqual([
      'deposit',
    ]);
    expect(at({ ...ready, allowlist: noted, join: stage('created') })).toEqual(['deposit']);
    expect(at({ ...ready, allowlist: { ...noted, state: 'added' }, join: stage('staked') })).toEqual(['join']);
    expect(at({ ...ready, allowlist: { ...noted, state: 'removed', reason: 'expired' } })).toEqual([]);
  });

  it('says whether the wallet is asked again', () => {
    expect(connectView(ready, page({ signing: true, sent: true })).earn[1].detail).toMatch(
      /Waiting for the blockchain/,
    );
    expect(connectView(ready, page()).earn[1].detail).toMatch(/asks you to confirm once/);
    expect(connectView(ready, page({ presigned: true })).earn[1].detail).toMatch(/when you signed in/);
  });

  it('follows the chain: registered, staked, member', () => {
    let v = connectView({ ...ready, join: stage('created') }, page());
    expect(states(v.earn)).toEqual({ fees: 'ok', register: 'ok', deposit: 'run', join: 'wait' });
    v = connectView({ ...ready, join: stage('staked') }, page());
    expect(states(v.earn)).toMatchObject({ deposit: 'ok', join: 'run' });
    expect(v.confirm).toBeNull();
    v = connectView({ ...ready, join: stage('joined') }, page());
    expect(v).toMatchObject({ phase: 'done', steps: ['done', 'done', 'done'] });
    expect(v.earn[3].detail).toBe('rhein-02 is a member of cluster ce1eaa.');
  });
});

describe('names and ends', () => {
  it('calls a machine by its own name, else by its key', () => {
    expect(machineName(machine())).toBe('rhein-02');
    expect(machineName(machine({ name: undefined }))).toBe('node 7d1746…464b');
    expect(machineName(undefined)).toBe('your machine');
    expect(['rhein-02', 'node 7d1746…464b', 'your machine'].map(cap)).toEqual([
      'rhein-02',
      'Node 7d1746…464b',
      'Your machine',
    ]);
  });

  it('says who ended it', () => {
    const revoked = { ...mine, status: 'revoked' as const, machine: machine(), allowlist: al('removed') };
    expect(endedText({ ...revoked, left_at: '2026-12-11T10:00:00Z' }).title).toBe(
      'You took rhein-02 out of the cluster',
    );
    expect(endedText(revoked).title).toBe('The cluster removed rhein-02');
    expect(endedText({ ...revoked, allowlist: { ...al('removed'), reclaimed_at: 'x' } }).body).toMatch(/went back/);
    expect(endedText({ ...link, status: 'expired' }).title).toBe('This link has expired');
  });
});

describe('installCommand', () => {
  it('fills every placeholder', () => {
    expect(installCommand('x -b {backend} -c {cluster} -k {code} {code}', 'jc_1', 'https://b', 'ce1e')).toBe(
      'x -b https://b -c ce1e -k jc_1 jc_1',
    );
  });
});

describe('checksDue', () => {
  const T = Date.parse('2026-12-11T08:19:30Z');
  const at = (ms: number) => new Date(T + ms).toISOString();
  const failed = checks([fail('node_info')], { checked_at: at(0) });
  const inv = (m: Machine, c?: ChecksRun): ProviderInvite => ({
    ...mine,
    machine: { ...m, registered_at: at(-3_000), last_report_at: at(-3_000) },
    checks: c,
  });

  it('checks a machine that reported and was not checked yet, but not one that stopped', () => {
    expect(checksDue(inv(machine()), T)).toBe(true);
    expect(checksDue(inv(machine({}, false)), T)).toBe(false);
    expect(checksDue(mine, T)).toBe(false);
  });
  it('checks again 20 s after a failed run, without waiting for the next report', () => {
    expect(checksDue(inv(machine(), failed), T + 19_999)).toBe(false);
    expect(checksDue(inv(machine(), failed), T + 20_000)).toBe(true);
  });
  it('checks again at once when the machine reports after a failed run, by time and not by text', () => {
    const i = inv(machine(), failed);
    i.machine = { ...i.machine!, last_report_at: at(1_000) };
    expect(checksDue(i, T + 1_000)).toBe(true);
    // Later, though it sorts before as text: 08:19:30.5Z is after 08:19:30Z.
    i.machine = { ...i.machine!, last_report_at: '2026-12-11T08:19:30.5Z' };
    i.checks = { ...failed, checked_at: '2026-12-11T08:19:30Z' };
    expect(checksDue(i, T + 500)).toBe(true);
  });
  it('does not check again after a passed run', () => {
    expect(checksDue(inv(machine(), checks(ALL.map(pass), { checked_at: at(0) })), T + 60_000)).toBe(false);
  });
  it('asks the wallet after sign-in when the run before it could not', () => {
    const i = inv(machine(), checks([pass('node_info')], { checked_at: at(0) }));
    expect(checksDue(i, T, false)).toBe(false);
    expect(checksDue(i, T, true)).toBe(true);
  });
  it('says the node may still be starting for 3 minutes after its first report, only after a failed run', () => {
    expect(mayBeStarting(inv(machine(), failed), T)).toBe(true);
    expect(mayBeStarting(inv(machine(), failed), T - 3_000 + 180_000)).toBe(false);
    expect(mayBeStarting(inv(machine()), T)).toBe(false);
    expect(mayBeStarting(inv(machine({}, false), failed), T)).toBe(false);
  });
});
