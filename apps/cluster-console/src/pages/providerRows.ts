import type { CloudHost } from '~/api/cloud';

import type { NodeRow } from './inferenceNodes';

/**
 * The rows of My nodes: every host of every operator of the provider, joined by
 * node id to the cluster's view of the node once the node has joined (a manager
 * can read it; a provider-only wallet cannot, so its rows stay host-only).
 */
export interface ProviderRow {
  /** Unique across operators: a host id is only unique at its operator. */
  key: string;
  /** The row the Inference nodes table draws: the joined node, or one made from the host alone. */
  node: NodeRow;
  /** True when `node` is the cluster's view; false when it only stands in for the host. */
  joined: boolean;
  /** The operator the host belongs to. */
  operator: string;
  /** The operator's host: its tier, timer, cost and actions. */
  host: CloudHost;
}

/** The stand-in node of a host the cluster has no node state for: what the host itself says. */
export function hostNode(h: Pick<CloudHost, 'id' | 'node_id' | 'name' | 'label'>): NodeRow {
  return {
    key: h.node_id ?? h.id,
    name: h.name,
    sub: h.node_id,
    provider: null,
    cards: h.label,
    remote: false,
    managed: false,
    up: null,
    version: null,
    lastSeen: null,
    instances: [],
    gpus: [],
  };
}

/** Rows for hosts, newest first; each takes the node of its `node_id` from `nodes` when that is there. */
export function providerRows(
  hosts: readonly { operator: string; host: CloudHost }[],
  nodes: readonly NodeRow[] | null,
): ProviderRow[] {
  const byId = new Map((nodes ?? []).map((n) => [n.key, n]));
  return [...hosts]
    .sort(
      (a, b) =>
        b.host.created_at.localeCompare(a.host.created_at) ||
        a.operator.localeCompare(b.operator) ||
        a.host.id.localeCompare(b.host.id),
    )
    .map(({ operator, host }) => {
      const node = host.node_id ? byId.get(host.node_id) : undefined;
      return { key: `${operator}/${host.id}`, node: node ?? hostNode(host), joined: !!node, operator, host };
    });
}
