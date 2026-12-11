import { ApiError, type ConsoleApi } from './client';

/**
 * A provider's way into the cluster (T30), as the console backend serves it:
 * invite → join code → machine report → checks from outside → allowlist (the
 * cluster puts down the deposit and fees) → signature 1 `create_node` →
 * signature 2 `join_cluster`. The backend never signs for the provider: both
 * signatures are the wallet's.
 */

/** open, claimed, machine_registered, revoked, expired. */
export type InviteStatus = 'open' | 'claimed' | 'machine_registered' | 'revoked' | 'expired';
/** The node on the chain (P8): none, taken (another account's), created, staked, joined, leaving, left. */
export type JoinStageName = 'none' | 'taken' | 'created' | 'staked' | 'joined' | 'leaving' | 'left';

export interface JoinCodeState {
  status: string;
  issued_at: string;
  expires_at: string;
  redeemed_at: string | null;
  node_key: string | null;
}

export interface MachineReport {
  v: number;
  cluster: string;
  node_key: string;
  sent_at: string;
  stage: string;
  mode: string;
  installer: string;
  node_version?: string;
  host?: string;
  ports?: Record<string, number>;
  hardware?: { cpus: number; memory_mb: number; disk_free_gb: number; gpus?: string[] };
  problems?: string[];
}

export interface Machine {
  node_key: string;
  registered_at: string;
  last_report_at: string;
  skew_ms: number;
  reports: number;
  stage: string;
  report: MachineReport;
  online: boolean;
}

export interface CheckResult {
  name: string;
  status: string;
  detail: string;
  ms: number;
}

export interface ChecksRun {
  checked_at: string;
  node_key: string;
  host: string;
  address: string;
  passed: boolean;
  results: CheckResult[];
}

/**
 * How a ready node gets into the cluster: the provider's join_cluster
 * (signature 2) once the allowlist holds its key, or the cluster manager's
 * add_node, with no signature 2.
 */
export type JoinsBy = 'join_cluster' | 'add_node';

/** requested (waiting for the chain checks and the add), added (on the allowlist, or with add_node in the cluster), removed. */
export interface Allowlist {
  joins_by: JoinsBy;
  node_key: string;
  state: 'requested' | 'added' | 'removed';
  reason: string | null;
  requests: number;
  requested_at: string;
  added_at: string | null;
  added_in: string | null;
  removed_at: string | null;
  removed_in: string | null;
  note: string;
  /** After a revoke: the cluster taking its deposit back. */
  reclaim_note?: string;
  reclaimed_at?: string;
  /** When an added key comes off the list if the node has not joined; null with add_node. */
  join_by: string | null;
}

export interface JoinStage {
  stage: JoinStageName;
  since: number;
  read_in: number;
  /** The account that holds the node's deposit: the cluster's, when it put it down. */
  stash: string | null;
  updated_at: string;
}

export interface ProviderInvite {
  id: string;
  status: InviteStatus;
  expires_at: string;
  claimed_at: string | null;
  revoked_at: string | null;
  /** The provider took this machine out itself (revoked_at is set too); null when a manager revoked it. */
  left_at?: string | null;
  join_code: JoinCodeState | null;
  cluster: { id: string; name: string };
  /** The provider took this invite itself, for another machine. */
  by_provider?: boolean;
  /** Known before asking; absent when the backend runs no allowlist queue. */
  joins_by?: JoinsBy;
  allowlist?: Allowlist;
  machine?: Machine;
  checks?: ChecksRun;
  join: JoinStage | null;
}

/**
 * Every machine the wallet has brought in, one invite each, newest first,
 * revoked ones too. `can_add` says the wallet may take the next invite itself
 * now: every machine has joined and it is under `max`.
 */
export interface MyMachines {
  invites: ProviderInvite[];
  can_add: boolean;
  max: number;
}

export interface IssuedCode {
  code: string;
  invite_id: string;
  expires_at: string;
}

export const joinApi = (api: ConsoleApi) => ({
  claim: (token: string) => api.post<ProviderInvite>('/invites/claim', { token }),
  /** The invite the wallet holds, else the one it held last (revoked); null when it never held one. */
  mine: async (signal?: AbortSignal): Promise<ProviderInvite | null> => {
    try {
      return await api.get<ProviderInvite>('/invites/mine', undefined, signal);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  /** Every invite the wallet has held, one per machine; empty when it never held one. */
  mineAll: (signal?: AbortSignal) => api.get<MyMachines>('/invites/mine/all', undefined, signal),
  /** The invite for the wallet's next machine, taken by the wallet itself (its machines have all joined). */
  another: () => api.post<ProviderInvite>('/invites/another', {}),
  /** The wallet takes its own machine out: the cluster removes the node and takes its deposit back. */
  leave: (id: string) => api.post<ProviderInvite>(`/invites/${encodeURIComponent(id)}/leave`, {}),
  issueCode: () => api.post<IssuedCode>('/join-codes', {}),
  runChecks: () => api.post<ChecksRun>('/machines/checks', {}),
  askToJoin: () => api.post<Allowlist>('/join/allowlist', {}),
});
