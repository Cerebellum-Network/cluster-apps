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
  /** False when this machine cannot be rented now; `unavailable_reason` says why. */
  available: boolean;
  /** Plain words, e.g. "out of capacity"; present when `available` is false. */
  unavailable_reason?: string;
  /** Spot pricing: the machine may be taken back by the cloud. */
  spot?: boolean;
  /** What a host of this offer starts with; absent from an older operator. */
  weights?: OfferWeights;
}

/** How a host of an offer starts: `warm` (models known on its weights volume), `cold` (no volume: all weights download) or `unknown`. */
export type StartKind = 'warm' | 'cold' | 'unknown';

export interface OfferWeights {
  /** The host gets a weights volume. */
  volume: boolean;
  volume_id?: string;
  /** The models the operator put on the volume; empty when none is known. */
  models: ModelRef[];
  start: StartKind;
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

/** What the operator lets a host do now. The console shows exactly these and never infers one. */
export type HostAction = 'extend' | 'stop' | 'start' | 'remove';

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
  /** The actions the operator allows now. Absent from an older operator: then the console offers none. */
  actions?: HostAction[];
  /** The weights volume the host mounts, when it has one. */
  volume_id?: string;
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

/** Start a stopped host (only where the operator lists `start`). */
export const startHostAgain = (api: ConsoleApi, id: string) =>
  api.post<CloudHost>(`/cloud/hosts/${encodeURIComponent(id)}/start`, {});

/** Delete the host's machine and forget the host; a running host is deleted too. */
export const removeHost = (api: ConsoleApi, id: string) =>
  api.del<{ id: string; removed: boolean }>(`/cloud/hosts/${encodeURIComponent(id)}`);

/** What a volume allows now; the console shows exactly these. */
export type VolumeAction = 'grow' | 'delete';

/** A weights volume at a provider. Every field after `size_gb` is absent when the cloud does not say. */
export interface CloudVolume {
  id: string;
  provider: string;
  name: string;
  region: string;
  size_gb: number;
  used_gb?: number;
  price_per_month?: number;
  attached_host?: { id: string; label: string };
  models: ModelRef[];
  /** The operator's offers mount this volume. */
  configured: boolean;
  actions?: VolumeAction[];
}

/** `supported` is false for a provider whose cloud has no volumes to manage. */
export interface VolumeProvider {
  id: string;
  name: string;
  supported: boolean;
}

export interface CloudVolumes {
  volumes: CloudVolume[];
  providers: VolumeProvider[];
  /** Maps a provider id to why its volumes could not be listed. */
  errors?: Record<string, string>;
}

export interface CreateVolumeBody {
  provider: string;
  name: string;
  size_gb: number;
  region: string;
}

export const getVolumes = (api: ConsoleApi, signal?: AbortSignal) =>
  api.get<CloudVolumes>('/cloud/volumes', undefined, signal);

export const createVolume = (api: ConsoleApi, body: CreateVolumeBody) => api.post<CloudVolume>('/cloud/volumes', body);

const volumePath = (provider: string, id: string) =>
  `/cloud/volumes/${encodeURIComponent(provider)}/${encodeURIComponent(id)}`;

export const growVolume = (api: ConsoleApi, v: Pick<CloudVolume, 'provider' | 'id'>, sizeGb: number) =>
  api.post<CloudVolume>(`${volumePath(v.provider, v.id)}/grow`, { size_gb: sizeGb });

export const deleteVolume = (api: ConsoleApi, v: Pick<CloudVolume, 'provider' | 'id'>) =>
  api.del<{ provider: string; id: string; deleted: boolean }>(volumePath(v.provider, v.id));
