import { describe, expect, it } from 'vitest';

import type { ProviderInvite } from '~/api/join';

import { joinSteps, managerAdds, nodeParams, nodeKeyOf } from './joinModel';

const base: ProviderInvite = {
  id: 'i1',
  status: 'claimed',
  expires_at: '2026-12-11T00:00:00Z',
  claimed_at: '2026-12-10T00:00:00Z',
  revoked_at: null,
  join_code: null,
  cluster: { id: '7f82', name: 'Dragon 1' },
  join: null,
};
const report = {
  v: 1,
  cluster: '7f82',
  node_key: 'aa'.repeat(32),
  sent_at: '',
  stage: 'started',
  mode: 'storage',
  installer: 't',
  host: '203.0.113.7',
  ports: { http: 8080, grpc: 9090, p2p: 9070 },
};
const machine = {
  node_key: 'aa'.repeat(32),
  registered_at: '',
  last_report_at: '',
  skew_ms: 0,
  reports: 1,
  stage: 'started',
  report,
  online: true,
};
const code = { status: 'redeemed', issued_at: '', expires_at: '', redeemed_at: '', node_key: 'aa'.repeat(32) };
const checks = (passed: boolean) => ({ checked_at: '', node_key: '', host: '', address: '', passed, results: [] });
const al = (state: 'requested' | 'added' | 'removed', joinsBy: 'join_cluster' | 'add_node' = 'join_cluster') => ({
  joins_by: joinsBy,
  node_key: 'aa'.repeat(32),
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

const states = (inv: ProviderInvite | null) => joinSteps(inv).map((s) => `${s.id}:${s.state}`);

describe('joinSteps', () => {
  it('starts at the invite', () => {
    expect(states(null)[0]).toBe('invite:now');
    expect(
      states(null)
        .slice(1)
        .every((s) => s.endsWith(':todo')),
    ).toBe(true);
  });

  it('walks the path to joined, one move at a time', () => {
    expect(states(base)[1]).toBe('code:now');
    expect(states({ ...base, join_code: code })[2]).toBe('machine:waiting');
    expect(states({ ...base, join_code: code, machine })[3]).toBe('checks:now');
    expect(states({ ...base, join_code: code, machine, checks: checks(false) })[3]).toBe('checks:failed');
    const passed = { ...base, join_code: code, machine, checks: checks(true) };
    expect(states(passed)[4]).toBe('ask:now');
    expect(states({ ...passed, allowlist: al('requested') })[5]).toBe('sign1:now');
    const created = { ...passed, allowlist: al('requested'), join: stage('created') };
    expect(states(created)[6]).toBe('deposit:waiting');
    const added = { ...passed, allowlist: al('added'), join: stage('staked') };
    expect(states(added).slice(5)).toEqual(['sign1:done', 'deposit:done', 'sign2:now']);
    const joined = { ...passed, allowlist: al('removed'), join: stage('joined') };
    expect(states(joined).every((s) => s.endsWith(':done'))).toBe(true);
  });

  it('has no signature 2 when the cluster manager adds the node', () => {
    const passed = { ...base, joins_by: 'add_node' as const, join_code: code, machine, checks: checks(true) };
    expect(managerAdds(passed)).toBe(true);
    expect(states(passed).map((s) => s.split(':')[0])).not.toContain('sign2');
    expect(joinSteps(passed).at(-1)?.title).toMatch(/add_node/);
    const ask = { ...passed, allowlist: al('requested', 'add_node') };
    expect(states({ ...ask, join: stage('staked') }).slice(5)).toEqual(['sign1:done', 'deposit:waiting']);
    const added = { ...passed, allowlist: al('added', 'add_node'), join: stage('staked') };
    expect(states(added).at(-1)).toBe('deposit:waiting');
    const joined = { ...passed, allowlist: al('removed', 'add_node'), join: stage('joined') };
    expect(states(joined).every((s) => s.endsWith(':done'))).toBe(true);
  });

  it('reads the mode from the queue entry when the invite does not carry it', () => {
    expect(managerAdds({ ...base, allowlist: al('requested', 'add_node') })).toBe(true);
    expect(managerAdds({ ...base, allowlist: al('requested') })).toBe(false);
    expect(managerAdds(base)).toBe(false);
  });

  it('ends what is left when the invite is revoked', () => {
    const revoked = { ...base, status: 'revoked' as const, join_code: code, machine };
    expect(
      states(revoked)
        .slice(3)
        .every((s) => s.endsWith(':ended')),
    ).toBe(true);
  });

  it('asks again when the key came off the list before the node joined', () => {
    const removed = { ...base, join_code: code, machine, checks: checks(true), allowlist: al('removed') };
    expect(states(removed)[4]).toBe('ask:failed');
    expect(states({ ...removed, join: stage('staked') })[4]).toBe('ask:failed');
    expect(states({ ...removed, join: stage('joined') })[4]).toBe('ask:done');
  });
});

describe('nodeParams', () => {
  it('registers the address the machine reported', () => {
    expect(nodeParams(report)).toEqual({
      params: {
        StorageParams: { mode: 'Storage', host: '203.0.113.7', httpPort: 8080, grpcPort: 9090, p2pPort: 9070 },
      },
      error: null,
    });
  });

  it('says why it cannot', () => {
    expect(nodeParams(undefined).error).toMatch(/not reported/);
    expect(nodeParams({ ...report, mode: 'gpu' }).error).toMatch(/storage nodes only/);
    expect(nodeParams({ ...report, ports: { http: 8080 } }).error).toMatch(/ports/);
  });

  it('keys the node by the machine key', () => {
    expect(nodeKeyOf({ ...base, machine })).toEqual({ StoragePubKey: '0x' + 'aa'.repeat(32) });
    expect(nodeKeyOf(base)).toBeNull();
  });
});
