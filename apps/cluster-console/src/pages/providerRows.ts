import type { CloudHost } from '~/api/cloud';

import { markStale, nodeGroup, type NodeRow } from './inferenceNodes';
import { compareNodes, GROUP, type Group } from './nodeOrder';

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
  /**
   * The operator's host: its tier, timer, cost and actions. Its status is the
   * cloud's, except that a host whose node has joined and is up is running
   * whatever the cloud still says (it lags a start by minutes).
   */
  host: CloudHost;
  /**
   * The host as it was when Remove was pressed, while the operator is still
   * deleting it: its last known run time and cost, which the operator no
   * longer keeps. Null otherwise.
   */
  removing: CloudHost | null;
}

/** Where a host sorts: its node's group once it runs (serving, loading, booting or down), booting while it starts, stopped when it is stopped or being removed. */
export function hostGroup(row: Pick<ProviderRow, 'host' | 'node' | 'joined' | 'removing'>): Group {
  const s = row.host.status;
  if (row.removing || s === 'stopped' || s === 'stopping' || s === 'failed') return GROUP.stopped;
  if (s === 'provisioning' || s === 'booting') return GROUP.booting;
  // running: its node says how it is (a wallet that cannot read the cluster only has the host's own word).
  if (row.joined) return nodeGroup(row.node);
  return row.host.node_id ? GROUP.serving : GROUP.booting;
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
    inFlight: 0,
    since: null,
    instances: [],
    gpus: [],
  };
}

/**
 * Rows for hosts in the shared node order (`compareNodes`), a host's created time being its age. Each takes the node of its `node_id` from `nodes` when that is
 * there; the node's instances are marked stale while its host stops, is
 * stopped or is being removed.
 */
export function providerRows(
  hosts: readonly { operator: string; host: CloudHost; removing?: CloudHost | null }[],
  nodes: readonly NodeRow[] | null,
): ProviderRow[] {
  const byId = new Map((nodes ?? []).map((n) => [n.key, n]));
  return hosts
    .map(({ operator, host: reported, removing = null }): ProviderRow => {
      const found = reported.node_id ? byId.get(reported.node_id) : undefined;
      // The node has joined and is up: the host is running, however late the cloud is to say so.
      let host: CloudHost =
        found?.up === true && (reported.status === 'provisioning' || reported.status === 'booting')
          ? { ...reported, status: 'running' }
          : reported;
      // The operator forgets a removed host's run time and cost the moment it deletes it: keep what was last known.
      if (removing) {
        host = {
          ...host,
          ran_minutes: removing.ran_minutes,
          total_cost: removing.total_cost,
          cost_so_far: removing.total_cost,
        };
      }
      const stale = removing || host.status === 'stopped' ? 'stopped' : host.status === 'stopping' ? 'stopping' : null;
      const base = found ?? hostNode(host);
      return {
        key: `${operator}/${host.id}`,
        node: found ? markStale(base, stale) : base,
        joined: !!found,
        operator,
        host,
        removing,
      };
    })
    .sort(
      (a, b) =>
        compareNodes({ ...hostOrder(a), name: a.node.name }, { ...hostOrder(b), name: b.node.name }) ||
        a.operator.localeCompare(b.operator) ||
        a.host.id.localeCompare(b.host.id),
    );
}

const hostOrder = (r: ProviderRow) => ({
  group: hostGroup(r),
  inFlight: r.node.inFlight,
  since: r.host.created_at,
  key: r.key,
});
