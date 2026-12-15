import { describe, expect, it } from 'vitest';

import { nodeParams } from './nodeParams';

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
});
