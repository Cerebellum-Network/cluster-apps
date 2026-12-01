/**
 * Cloud GPU hosts on the console backend (ddc-node console-backend cloud
 * routes, manager-only): the providers and offers a cluster may start, and the
 * hosts it started. Field names are the wire's snake_case.
 */
import type { ConsoleApi } from './client';
import type { ModelRef } from './modelControl';

export interface CloudOffer {
  id: string;
  label: string;
  gpu: string;
  gpu_count: number;
  vram_gb: number;
  region: string;
  price_per_hour: number;
  /** False when the provider has none of this machine right now; absent means available. */
  available?: boolean;
}

/** What the provider account holds; every field is optional, and a provider without any has no `account`. */
export interface CloudAccount {
  balance_usd?: number;
  quota_gpus?: number;
  gpus_in_use?: number;
}

export interface CloudProvider {
  id: string;
  name: string;
  offers: CloudOffer[];
  account?: CloudAccount;
  /** Set when this provider's offers could not be read; `offers` is then empty. */
  error?: string;
}

/** `{enabled: false}` alone means the cluster has no cloud hosts: the console hides the feature. */
export interface CloudConfig {
  enabled: boolean;
  default_ttl_minutes?: number;
  max_ttl_minutes?: number;
  providers?: CloudProvider[];
  preload_models?: ModelRef[];
}

export type HostStatus = 'provisioning' | 'booting' | 'running' | 'stopping' | 'stopped' | 'failed';

export interface CloudHost {
  id: string;
  provider: string;
  offer_id: string;
  label: string;
  name: string;
  status: HostStatus;
  /** The inference node id once the host's node reports to the cluster; null before. */
  node_id: string | null;
  endpoint: string | null;
  created_at: string;
  /** Null once the host is stopped: a stopped host does not auto-stop. */
  expires_at: string | null;
  price_per_hour: number;
  cost_so_far: number;
  /** The models to load once the node joins; a model alone or wrapped as the request sends it. */
  preload: (ModelRef | { model: ModelRef })[] | null;
  error: string | null;
  /** When the host stopped; null while it runs. */
  stopped_at: string | null;
  /** Minutes the host ran and what it cost, all runs together (a host started again adds up). */
  ran_minutes: number;
  total_cost: number;
  /** The weights volume the host mounts; it survives a stop and a remove. */
  volume_id: string;
  /** The stopped host's node key was given to another host. */
  key_released: boolean;
}

export interface StartHostBody {
  provider: string;
  offer_id: string;
  ttl_minutes: number;
  preload: { model: ModelRef }[];
}

/** `errors` maps a provider id to why its hosts could not be listed; its hosts are then absent from `hosts`. */
export interface CloudHosts {
  hosts: CloudHost[];
  errors?: Record<string, string>;
}

export const getCloud = (api: ConsoleApi, signal?: AbortSignal) => api.get<CloudConfig>('/cloud', undefined, signal);

export const getHosts = (api: ConsoleApi, signal?: AbortSignal) =>
  api.get<CloudHosts>('/cloud/hosts', undefined, signal);

export const startHost = (api: ConsoleApi, body: StartHostBody) => api.post<CloudHost>('/cloud/hosts', body);

export const extendHost = (api: ConsoleApi, id: string, minutes: number) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/extend`, { minutes });

export const stopHost = (api: ConsoleApi, id: string) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/stop`, {});

/** Start a stopped host again; `offer_id` restarts it on another offer of the same provider (on-demand instead of spot). */
export interface StartAgainBody {
  ttl_minutes?: number;
  offer_id?: string;
}

export const startHostAgain = (api: ConsoleApi, id: string, body: StartAgainBody = {}) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/start`, body);

/** Forget a stopped or failed host; its weights volume is kept. */
export const removeHost = (api: ConsoleApi, id: string) =>
  api.del<{ id: string; removed: boolean }>(`/cloud/hosts/${encodeURIComponent(id)}`);
