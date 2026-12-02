import { describe, expect, it } from 'vitest';

import type { CloudHost } from '~/api/cloud';

import type { NodeRow } from './inferenceNodes';
import { hostNode, providerRows } from './providerRows';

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

  it('merges operators, newest first, with unique keys for the same host id', () => {
    const rows = providerRows(
      [
        { operator: 'b', host: host({ created_at: '2026-12-02T09:00:00Z' }) },
        { operator: 'a', host: host({ created_at: '2026-12-02T11:00:00Z' }) },
      ],
      [],
    );
    expect(rows.map((r) => r.key)).toEqual(['a/h1', 'b/h1']);
  });
});
