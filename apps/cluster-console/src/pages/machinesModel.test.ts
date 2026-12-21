import { describe, expect, it } from 'vitest';

import type { ProviderInvite } from '~/api/join';

import { machineRows, nextMachine } from './machinesModel';

const KEY = 'ab'.repeat(32);
const inv = (p: Partial<ProviderInvite> = {}): ProviderInvite => ({
  id: 'i' + Math.random(),
  status: 'machine_registered',
  expires_at: '',
  claimed_at: '',
  revoked_at: null,
  join_code: null,
  cluster: { id: 'ce1e', name: '' },
  join: null,
  ...p,
});
const machine = (online = true) => ({
  node_key: KEY,
  registered_at: '',
  last_report_at: '2026-12-10T12:00:00Z',
  skew_ms: 0,
  reports: 2,
  stage: 'started',
  online,
  report: {
    v: 1,
    cluster: 'ce1e',
    node_key: KEY,
    sent_at: '',
    stage: 'started',
    mode: 'storage',
    installer: 't',
    host: '203.0.113.7',
    hardware: { cpus: 16, memory_mb: 65536, disk_free_gb: 1800, gpus: ['RTX 4090'] },
  },
});
const joined = { stage: 'joined' as const, since: 1, read_in: 1, stash: null, updated_at: '' };

describe('machineRows', () => {
  it('names the machine and says how it is', () => {
    const [r] = machineRows([inv({ machine: machine(), join: joined, by_provider: true })]);
    expect(r).toMatchObject({
      name: 'node ababab…abab',
      host: '203.0.113.7',
      hardware: '16 cores · 64 GB · 1800 GB free · RTX 4090',
      status: ['success', 'In the cluster'],
      connecting: false,
      byProvider: true,
    });
    const m = machine();
    expect(machineRows([inv({ machine: { ...m, report: { ...m.report, name: 'rhein-02' } } })])[0].name).toBe(
      'rhein-02',
    );
  });

  it('tells offline, connecting, waiting, leaving and removed apart', () => {
    const st = (p: Partial<ProviderInvite>) => machineRows([inv(p)])[0].status[1];
    expect(st({ machine: machine(false), join: joined })).toBe('Offline');
    const bad = machine();
    const troubled = { ...bad, report: { ...bad.report, problems: ['the node does not answer on port 8080'] } };
    expect(st({ machine: troubled, join: joined })).toBe('Needs attention');
    expect(st({ machine: { ...troubled, online: false }, join: joined })).toBe('Offline');
    expect(st({ machine: machine() })).toBe('Connecting');
    expect(st({ status: 'claimed' })).toBe('Waiting for the command');
    expect(st({ status: 'revoked', machine: machine(), join: { ...joined, stage: 'leaving' } })).toBe('Leaving');
    expect(st({ status: 'revoked', machine: machine(), join: { ...joined, stage: 'left' } })).toBe('Removed');
  });

  it('says a machine the provider took out is leaving, then left; only one in the cluster may be taken out', () => {
    const row = (p: Partial<ProviderInvite>) => machineRows([inv(p)])[0];
    const out = { status: 'revoked' as const, left_at: '2026-12-11T10:00:00Z', machine: machine() };
    expect(row({ ...out, join: joined }).status[1]).toBe('Leaving');
    expect(row({ ...out, join: { ...joined, stage: 'left' } }).status[1]).toBe('Left');
    expect(row({ machine: machine(), join: joined }).canLeave).toBe(true);
    expect(row({ machine: machine(false), join: joined }).canLeave).toBe(true);
    expect(row({ machine: machine() }).canLeave).toBe(false);
    expect(row({ ...out, join: joined }).canLeave).toBe(false);
  });

  it('drops a revoked invite that never had a machine', () => {
    expect(machineRows([inv({ status: 'revoked' })])).toEqual([]);
  });
});

describe('nextMachine', () => {
  const all = (invites: ProviderInvite[], can_add: boolean, max = 3) => ({ invites, can_add, max });
  it('offers nothing to a wallet with no machine: the first comes with a link', () => {
    expect(nextMachine(null)).toEqual({ kind: 'none' });
    expect(nextMachine(all([], false))).toEqual({ kind: 'none' });
  });
  it('continues the machine in progress before anything else', () => {
    expect(nextMachine(all([inv({ machine: machine() })], false))).toEqual({ kind: 'continue' });
  });
  it('offers another machine, or says the limit', () => {
    const done = inv({ machine: machine(), join: joined });
    expect(nextMachine(all([done], true))).toEqual({ kind: 'add' });
    expect(nextMachine(all([done, { ...done, id: 'x' }], false, 2))).toEqual({ kind: 'limit', max: 2 });
  });
});
