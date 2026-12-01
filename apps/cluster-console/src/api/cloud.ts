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
}

export interface CloudProvider {
  id: string;
  name: string;
  offers: CloudOffer[];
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
  expires_at: string;
  price_per_hour: number;
  cost_so_far: number;
  /** The models to load once the node joins; a model alone or wrapped as the request sends it. */
  preload: (ModelRef | { model: ModelRef })[] | null;
  error: string | null;
}

export interface StartHostBody {
  provider: string;
  offer_id: string;
  ttl_minutes: number;
  preload: { model: ModelRef }[];
}

export const getCloud = (api: ConsoleApi, signal?: AbortSignal) => api.get<CloudConfig>('/cloud', undefined, signal);

export const getHosts = (api: ConsoleApi, signal?: AbortSignal) =>
  api.get<{ hosts: CloudHost[] }>('/cloud/hosts', undefined, signal);

export const startHost = (api: ConsoleApi, body: StartHostBody) => api.post<CloudHost>('/cloud/hosts', body);

export const extendHost = (api: ConsoleApi, id: string, minutes: number) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/extend`, { minutes });

export const stopHost = (api: ConsoleApi, id: string) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/stop`, {});
