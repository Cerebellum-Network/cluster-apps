import { describe, expect, it } from 'vitest';

import type { CheckResult, ProviderInvite } from '~/api/join';

import { checksDue, connectView, installCommand, mayBeStarting, type PageState } from './connectModel';

const KEY = '7d1746d31cde682bc5f0a409ede5c2740347448238f862e28aa5b42b056b464b';
const base: ProviderInvite = {
  id: 'i1',
  status: 'claimed',
  expires_at: '2026-12-11T00:00:00Z',
  claimed_at: '2026-12-10T00:00:00Z',
  revoked_at: null,
  join_code: null,
  cluster: { id: 'ce1eaa', name: '' },
  joins_by: 'add_node',
  join: null,
};
const machine = (online = true) => ({
  node_key: KEY,
  registered_at: '',
  last_report_at: '',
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
    host: '203.0.113.7',
    ports: { http: 8080, grpc: 9090, p2p: 9070 },
    hardware: { cpus: 12, memory_mb: 0, disk_free_gb: 21 },
  },
});
const pass = (name: string): CheckResult => ({ name, status: 'pass', detail: `${name} is fine`, ms: 1 });
const ALL = ['address', 'node_info', 'grpc_port', 'p2p_tls', 'node_key_free', 'wallet_funds'];
const checks = (results: CheckResult[]) => ({
  checked_at: '',
  node_key: KEY,
  host: '',
  address: '',
  passed: results.every((r) => r.status === 'pass'),
  results,
});
const al = (state: 'requested' | 'added' | 'removed') => ({
  joins_by: 'add_node' as const,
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
  join_by: null,
});
const stage = (s: NonNullable<ProviderInvite['join']>['stage']) => ({
  stage: s,
  since: 1,
  read_in: 1,
  stash: null,
  updated_at: '',
});
const page = (p: Partial<PageState> = {}): PageState => ({ feesReady: false, checking: false, signing: false, ...p });
const states = (rows: { key: string; state: string }[]) => Object.fromEntries(rows.map((r) => [r.key, r.state]));

describe('connectView', () => {
  it('waits for the command before the machine reports', () => {
    const v = connectView(base, page());
    expect(v.phase).toBe('setup');
    expect(v.steps).toEqual(['now', 'done', 'later']);
    expect(v.setup[0]).toMatchObject({ key: 'machine', state: 'wait' });
    expect(v.setup.every((r) => r.state === 'wait')).toBe(true);
    expect(v.setup.map((r) => r.key)).not.toContain('gpu_health');
    expect(v.name).toBe('your node');
  });

  it('shows the machine and spins the first check while checking', () => {
    const v = connectView({ ...base, machine: machine() }, page({ checking: true }));
    expect(v.setup[0].state).toBe('ok');
    expect(v.setup[0].detail).toContain('203.0.113.7 · 12 cores · 21 GB free');
    expect(v.setup[0].detail).not.toContain('memory'); // no figure is better than 0 GB
    expect(v.setup[1]).toMatchObject({ key: 'address', state: 'run' });
    expect(v.setup.slice(2).every((r) => r.state === 'wait')).toBe(true);
    expect(v.name).toBe('node 7d1746…464b');
  });

  it('gives a fix for each check that failed, and stays on setup', () => {
    const results = ALL.map(pass);
    results[2] = { name: 'grpc_port', status: 'fail', detail: 'port 9090: connection refused', ms: 2 };
    results[5] = { name: 'wallet_funds', status: 'unknown', detail: '', ms: 2 };
    const v = connectView({ ...base, machine: machine(), checks: checks(results) }, page());
    expect(v.phase).toBe('setup');
    const grpc = v.setup.find((r) => r.key === 'grpc_port')!;
    expect(grpc).toMatchObject({ state: 'fail', detail: 'Port 9090: connection refused.' });
    expect(grpc.fix).toMatch(/firewall/);
    expect(v.setup.find((r) => r.key === 'wallet_funds')).toMatchObject({
      state: 'fail',
      detail: 'Could not be checked.',
    });
    expect(v.setup.find((r) => r.key === 'address')!.state).toBe('ok');
  });

  it('says a machine that stopped reporting needs looking at', () => {
    const v = connectView({ ...base, machine: machine(false) }, page());
    expect(v.setup[0].state).toBe('fail');
    expect(v.setup[0].fix).toMatch(/same key/);
  });

  it('shows the GPU check only when the machine has one', () => {
    const v = connectView({ ...base, machine: machine(), checks: checks([...ALL, 'gpu_health'].map(pass)) }, page());
    expect(v.setup.map((r) => r.key)).toContain('gpu_health');
  });

  it('moves to start earning once every check passed: fees first, then one confirmation', () => {
    const inv = { ...base, machine: machine(), checks: checks(ALL.map(pass)) };
    let v = connectView(inv, page());
    expect(v.phase).toBe('earn');
    expect(v.steps).toEqual(['done', 'done', 'now']);
    expect(states(v.earn)).toEqual({ fees: 'wait', register: 'wait', deposit: 'wait', join: 'wait' });
    expect(v.confirm).toBeNull();

    v = connectView({ ...inv, allowlist: al('requested') }, page());
    expect(states(v.earn).fees).toBe('run');

    v = connectView({ ...inv, allowlist: al('requested') }, page({ feesReady: true, deposit: '10 CERE' }));
    expect(states(v.earn)).toMatchObject({ fees: 'ok', register: 'act' });
    expect(v.confirm).toBe('register');
    expect(v.earn[2].detail).toContain('the 10 CERE deposit');

    v = connectView({ ...inv, allowlist: al('requested') }, page({ feesReady: true, signing: true }));
    expect(states(v.earn).register).toBe('run');
    expect(v.confirm).toBeNull();
  });

  it('follows the chain: registered, staked, member', () => {
    const inv = { ...base, machine: machine(), checks: checks(ALL.map(pass)), allowlist: al('requested') };
    let v = connectView({ ...inv, join: stage('created') }, page());
    expect(states(v.earn)).toEqual({ fees: 'ok', register: 'ok', deposit: 'run', join: 'wait' });
    v = connectView({ ...inv, join: stage('staked') }, page());
    expect(states(v.earn)).toMatchObject({ deposit: 'ok', join: 'run' });
    v = connectView({ ...inv, join: stage('joined') }, page());
    expect(v.phase).toBe('done');
    expect(v.steps).toEqual(['done', 'done', 'done']);
    expect(v.earn[3].detail).toBe('Node 7d1746…464b is a member of cluster ce1eaa.');
  });

  it('stays in earn when the checks are re-run after the node registered', () => {
    const v = connectView({ ...base, machine: machine(), join: stage('created') }, page({ checking: true }));
    expect(v.phase).toBe('earn');
  });

  it('asks for the second confirmation with join_cluster', () => {
    const inv = {
      ...base,
      joins_by: 'join_cluster' as const,
      machine: machine(),
      checks: checks(ALL.map(pass)),
      allowlist: { ...al('added'), joins_by: 'join_cluster' as const },
      join: stage('staked'),
    };
    const v = connectView(inv, page());
    expect(v.earn[3]).toMatchObject({ state: 'act', detail: 'Your wallet asks you to confirm joining.' });
    expect(v.confirm).toBe('join');
  });

  it('ends on a revoked invite, even for a member', () => {
    const v = connectView({ ...base, status: 'revoked', machine: machine(), join: stage('joined') }, page());
    expect(v.phase).toBe('ended');
  });
});

describe('machine row', () => {
  it('shows the node version and what the machine reports', () => {
    const m = machine();
    const v = connectView(
      {
        ...base,
        machine: { ...m, report: { ...m.report, node_version: 'v1.2.3', problems: ['2 CPU cores, below the 4'] } },
      },
      page(),
    );
    expect(v.setup[0].detail).toContain('Node v1.2.3.');
    expect(v.setup[0].state).toBe('ok');
    expect(v.setup[0].fix).toBe('The machine reports: 2 CPU cores, below the 4.');
  });
});

describe('installCommand', () => {
  it('fills every placeholder', () => {
    expect(installCommand('x -b {backend} -c {cluster} -k {code} {code}', 'jc_1', 'https://b', 'ce1e')).toBe(
      'x -b https://b -c ce1e -k jc_1 jc_1',
    );
  });
});

describe('a node that is still starting', () => {
  it('waits on the node checks instead of asking to fix them, and still fails the others', () => {
    const fail = (name: string): CheckResult => ({ name, status: 'fail', detail: `${name} failed`, ms: 1 });
    const inv = {
      ...base,
      machine: machine(),
      checks: checks([pass('address'), fail('node_info'), fail('grpc_port'), fail('p2p_tls'), fail('wallet_funds')]),
    };
    const starting = connectView(inv, page({ starting: true })).setup;
    expect(states(starting)).toMatchObject({
      node_info: 'wait',
      grpc_port: 'wait',
      p2p_tls: 'wait',
      wallet_funds: 'fail',
    });
    expect(starting.find((r) => r.key === 'node_info')?.fix).toBeUndefined();
    expect(states(connectView(inv, page()).setup)).toMatchObject({
      node_info: 'fail',
      grpc_port: 'fail',
      p2p_tls: 'fail',
    });
  });
});

describe('checksDue', () => {
  const T = Date.parse('2026-12-11T08:19:30Z');
  const at = (ms: number) => new Date(T + ms).toISOString();
  const failed = { ...checks([{ ...pass('node_info'), status: 'fail' as const }]), checked_at: at(0) };
  const inv = (m: ReturnType<typeof machine>, c?: ReturnType<typeof checks>): ProviderInvite => ({
    ...base,
    machine: { ...m, registered_at: at(-3_000), last_report_at: at(-3_000) },
    checks: c,
  });

  it('checks a machine that reported and was not checked yet, but not one that stopped', () => {
    expect(checksDue(inv(machine()), T)).toBe(true);
    expect(checksDue(inv(machine(false)), T)).toBe(false);
    expect(checksDue({ ...base }, T)).toBe(false);
  });
  it('checks again 20 s after a failed run, without waiting for the next report', () => {
    expect(checksDue(inv(machine(), failed), T + 19_999)).toBe(false);
    expect(checksDue(inv(machine(), failed), T + 20_000)).toBe(true);
  });
  it('checks again at once when the machine reports after a failed run', () => {
    const i = inv(machine(), failed);
    i.machine = { ...i.machine!, last_report_at: at(1_000) };
    expect(checksDue(i, T + 1_000)).toBe(true);
  });
  it('does not check again after a passed run', () => {
    expect(checksDue(inv(machine(), { ...checks([pass('node_info')]), checked_at: at(0) }), T + 60_000)).toBe(false);
  });
  it('says the node may still be starting for 3 minutes after its first report, only after a failed run', () => {
    expect(mayBeStarting(inv(machine(), failed), T)).toBe(true);
    expect(mayBeStarting(inv(machine(), failed), T - 3_000 + 180_000)).toBe(false);
    expect(mayBeStarting(inv(machine()), T)).toBe(false);
    expect(mayBeStarting(inv(machine(false), failed), T)).toBe(false);
  });
});
