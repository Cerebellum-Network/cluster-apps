import { describe, expect, it } from 'vitest';

import type { ProviderInvite } from '~/api/join';

import { nodeKeyOf, nodeParams } from './nodeParams';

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
