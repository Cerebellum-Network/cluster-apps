import { describe, expect, it } from 'vitest';

import type { CloudHost } from '~/api/cloud';

import type { NodeRow } from './inferenceNodes';
import { hostGroup, hostNode, providerRows } from './providerRows';

const host = (over: Partial<CloudHost>): CloudHost =>
  ({
    id: 'h1',
    name: 'verda-1',
    label: '1 × H100 80GB',
    node_id: null,
    created_at: '2026-12-02T10:00:00Z',
    ...over,
  }) as CloudHost;

const node = (key: string): NodeRow => ({ ...hostNode(host({ node_id: key })), key, managed: true, up: true });

describe('providerRows', () => {
  it('stands in for a host with no node state', () => {
    const [r] = providerRows([{ operator: 'a', host: host({}) }], null);
    expect(r.joined).toBe(false);
    expect(r.node.name).toBe('verda-1');
    expect(r.node.cards).toBe('1 × H100 80GB');
    expect(r.key).toBe('a/h1');
  });

  it('joins a host to its node by node id', () => {
    const rows = providerRows([{ operator: 'a', host: host({ node_id: 'n1' }) }], [node('n1'), node('n2')]);
    expect(rows).toHaveLength(1);
    expect(rows[0].joined).toBe(true);
    expect(rows[0].node.key).toBe('n1');
  });

  it('keeps a host whose node is not in the view host-only, and does not list nodes without a host', () => {
    const rows = providerRows([{ operator: 'a', host: host({ node_id: 'gone' }) }], [node('n2')]);
    expect(rows.map((r) => r.joined)).toEqual([false]);
  });

  it('merges operators, with unique keys for the same host id', () => {
    const rows = providerRows(
      [
        { operator: 'b', host: host({}) },
        { operator: 'a', host: host({}) },
      ],
      [],
    );
    expect(rows.map((r) => r.key)).toEqual(['a/h1', 'b/h1']);
  });

  it('sorts serving, booting, stopped, down; same age and load: by name', () => {
    const inst = (state: 'ready' | 'loading') => ({
      key: '1338/m/v1',
      name: 'm',
      bucket: '1338',
      version: 'v1',
      status: state,
      load: { phase: state },
      gpuIds: ['0'],
      ambiguous: false,
    });
    const nodes: NodeRow[] = [
      { ...node('n-up'), instances: [inst('ready')] },
      { ...node('n-down'), up: false },
    ];
    const rows = providerRows(
      [
        { operator: 'a', host: host({ id: 'd', name: 'zdown', node_id: 'n-down', status: 'running' }) },
        { operator: 'a', host: host({ id: 's', name: 'astopped', status: 'stopped' }) },
        { operator: 'a', host: host({ id: 'b', name: 'booting', status: 'provisioning' }) },
        { operator: 'a', host: host({ id: 'u2', name: 'b-up', node_id: 'n-up', status: 'running' }) },
        { operator: 'a', host: host({ id: 'u1', name: 'a-up', node_id: 'n-up', status: 'running' }) },
      ],
      nodes,
    );
    expect(rows.map((r) => r.host.id)).toEqual(['u1', 'u2', 'b', 's', 'd']);
    expect(rows.map(hostGroup)).toEqual([0, 0, 2, 3, 4]);
  });

  it('a host whose node has joined and is up is running, whatever the cloud still says', () => {
    for (const status of ['provisioning', 'booting'] as const) {
      const [r] = providerRows([{ operator: 'a', host: host({ node_id: 'n1', status }) }], [node('n1')]);
      expect(r.host.status).toBe('running');
    }
    const [down] = providerRows(
      [{ operator: 'a', host: host({ node_id: 'n1', status: 'provisioning' }) }],
      [{ ...node('n1'), up: false }],
    );
    expect(down.host.status).toBe('provisioning');
    const [alone] = providerRows([{ operator: 'a', host: host({ node_id: 'n1', status: 'provisioning' }) }], null);
    expect(alone.host.status).toBe('provisioning');
  });

  it('a stopping or stopped host does not show its model as ready', () => {
    const inst = {
      key: '1338/m/v1',
      name: 'm',
      bucket: '1338',
      version: 'v1',
      status: 'ready',
      load: { phase: 'ready' as const },
      gpuIds: ['0'],
      ambiguous: false,
    };
    const n: NodeRow = { ...node('n1'), instances: [inst] };
    const states = (status: CloudHost['status']) =>
      providerRows([{ operator: 'a', host: host({ node_id: 'n1', status }) }], [n])[0].node.instances[0].stale;
    expect(states('stopping')).toBe('stopping');
    expect(states('stopped')).toBe('stopped');
    expect(states('running')).toBeUndefined();
  });

  it('a host being removed keeps its last known run time and cost', () => {
    const last = host({ status: 'stopped', ran_minutes: 94, total_cost: 21.6 });
    const gone = host({ status: 'stopping', ran_minutes: 0, total_cost: 0 });
    const [r] = providerRows([{ operator: 'a', host: gone, removing: last }], null);
    expect(r.removing).toBe(last);
    expect(r.host.ran_minutes).toBe(94);
    expect(r.host.total_cost).toBe(21.6);
    expect(hostGroup(r)).toBe(3);
  });

  it('orders hosts of one group by requests in flight, then newest first', () => {
    const busy = { ...node('n-busy'), inFlight: 5 };
    const idle = { ...node('n-idle'), inFlight: 1 };
    const rows = providerRows(
      [
        { operator: 'a', host: host({ id: 'old', name: 'a', node_id: 'n-idle', created_at: '2026-11-01T00:00:00Z' }) },
        { operator: 'a', host: host({ id: 'new', name: 'b', node_id: 'n-idle2', created_at: '2026-12-01T00:00:00Z' }) },
        { operator: 'a', host: host({ id: 'busy', name: 'z', node_id: 'n-busy', created_at: '2026-10-01T00:00:00Z' }) },
      ],
      [busy, idle, { ...idle, key: 'n-idle2' }],
    );
    expect(rows.map((r) => r.host.id)).toEqual(['busy', 'new', 'old']);
  });

  it('puts a loading node after a serving one and before a booting host', () => {
    const loading = {
      ...node('n-load'),
      instances: [
        {
          key: 'b/m/v',
          name: 'm',
          bucket: 'b',
          version: 'v',
          status: 'loading',
          load: { phase: 'loading' as const },
          gpuIds: null,
          ambiguous: false,
        },
      ],
    };
    const rows = providerRows(
      [
        { operator: 'a', host: host({ id: 'boot', name: 'a', status: 'booting' }) },
        { operator: 'a', host: host({ id: 'load', name: 'b', node_id: 'n-load', status: 'running' }) },
        { operator: 'a', host: host({ id: 'up', name: 'c', node_id: 'n-up', status: 'running' }) },
      ],
      [loading, node('n-up')],
    );
    expect(rows.map((r) => r.host.id)).toEqual(['up', 'load', 'boot']);
  });
});
