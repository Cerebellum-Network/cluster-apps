import { ApiError, type ConsoleApi } from './client';

/**
 * A provider's way into the cluster (T30), as the console backend serves it:
 * invite → join code → machine report → checks from outside → the provider
 * signs in and claims the invite → the cluster sends the fees → the provider's one signature `create_node` → the cluster
 * puts down the deposit and adds the node (`add_node`). The backend never
 * signs for the provider: `create_node` is the wallet's.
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
  /** The machine's own host name. */
  name?: string;
  ports?: Record<string, number>;
  hardware?: { cpus: number; memory_mb: number; disk_free_gb: number; gpus?: string[] };
  /** How busy the machine was since its last report; absent from an agent that does not measure it. */
  load?: {
    cpu_percent: number;
    memory_used_mb: number;
    disk_total_gb: number;
    /** What the node's own data takes on the disk. */
    node_data_mb: number;
    net_in_bytes_per_s: number;
    net_out_bytes_per_s: number;
    uptime_s: number;
    /** Each GPU at the report; one that does not say its use is left out (hardware.gpus names them all). */
    gpus?: GPULoad[];
  };
  /** What the agent found wrong on the machine, in words. */
  problems?: string[];
}

export interface GPULoad {
  /** Its number on the machine, from 0. */
  index: number;
  name: string;
  use_percent: number;
  memory_used_mb: number;
  memory_total_mb: number;
  temperature_c?: number;
}

/** A machine's load averaged over one clock hour. */
export interface HourLoad {
  hour: string;
  cpu_percent: number;
  memory_used_mb: number;
  disk_used_gb: number;
  net_in_bytes_per_s: number;
  net_out_bytes_per_s: number;
  gpus?: { index: number; use_percent: number; memory_used_mb: number; temperature_c?: number }[];
}

/** One machine's load over time, oldest first; an hour with none reported is absent. */
export interface MachineLoad {
  hours_back: number;
  hours: HourLoad[];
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
  /** Hours it reported in on each of the last 30 UTC days, oldest first; only in My machines (mine/all). */
  reported_days?: { day: string; hours: number }[];
  /** The first hour the backend kept for it: hours before are unknown, not missed. */
  reported_since?: string;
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
  /** The ports it was checked on, as the report named them. */
  ports?: Record<string, number>;
  address: string;
  passed: boolean;
  results: CheckResult[];
}

/** The cluster's queue for the node: requested (waiting for the chain checks and add_node), added (in the cluster), removed. */
export interface Allowlist {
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
  allowlist?: Allowlist;
  machine?: Machine;
  checks?: ChecksRun;
  join: JoinStage | null;
  /**
   * What registering costs the wallet (smallest unit) and whether the cluster's sponsor sent it. A
   * wallet that could already pay is sent nothing. Absent when the cluster has no sponsor.
   */
  fees?: { needed: string; sent: boolean };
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
  /** What an invite link is, for whoever holds it: no session. Its machine and checks until a wallet claims it. */
  open: (token: string) => api.post<ProviderInvite>('/invites/open', { token }),
  /** The join code of a link nobody has claimed: the machine is set up before anyone signs in. */
  openCode: (token: string) => api.post<IssuedCode>('/invites/join-code', { token }),
  openChecks: (token: string) => api.post<ChecksRun>('/invites/checks', { token }),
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
  /** How busy one of the wallet's machines was in each of the last hours. */
  load: (id: string, hours: number, signal?: AbortSignal) =>
    api.get<MachineLoad>(`/invites/mine/${encodeURIComponent(id)}/load`, { hours }, signal),
  /** The invite for the wallet's next machine, taken by the wallet itself (its machines have all joined). */
  another: () => api.post<ProviderInvite>('/invites/another', {}),
  /** The wallet takes its own machine out: the cluster removes the node and takes its deposit back. */
  leave: (id: string) => api.post<ProviderInvite>(`/invites/${encodeURIComponent(id)}/leave`, {}),
  issueCode: () => api.post<IssuedCode>('/join-codes', {}),
  runChecks: () => api.post<ChecksRun>('/machines/checks', {}),
  askToJoin: () => api.post<Allowlist>('/join/allowlist', {}),
});
