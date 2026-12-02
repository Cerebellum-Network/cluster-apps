/**
 * Model control on the console backend (ddc-node PR #1606, manager-only):
 * the node's GPUs, a model instance's settings, load / reload / unload and the
 * task a load or reload returns. Field names are the wire's snake_case.
 */
import type { ConsoleApi } from './client';

/** `bucket/name/version`: one model, as the backend and the node address it. */
export interface ModelRef {
  bucket: string;
  name: string;
  version: string;
}

/** The deployment overrides object of the inference runtime (replaced whole, `{}` clears). */
export type Overrides = Record<string, unknown>;

/** `null` free, `"this"` held by the instance asked about, else another model's `bucket/name/version`. */
export type HeldBy = string | null;

export interface NodeGpu {
  device_id: string;
  model: string;
  vram_total_bytes: number;
  vram_used_bytes: number;
  held_by: HeldBy;
}

export interface NodeGpus {
  node_id: string;
  node_status: 'online' | 'offline';
  last_seen: string;
  gpus: NodeGpu[];
}

/** Weights fetched so far; present only while downloading. `percent` is 0 to 100. */
export interface DownloadProgress {
  bytes_done: number;
  bytes_total: number;
  percent: number;
}

export type LoadPhase = 'downloading' | 'loading' | 'ready' | 'error';

/**
 * Where a model is in its load, as the node reports it (ddc-node PR #1607).
 * Every field is optional: an older node sends none of them.
 */
export interface LoadProgress {
  phase?: LoadPhase;
  /** RFC 3339. */
  phase_started_at?: string;
  progress?: DownloadProgress;
  /** The engine's last lines: while it starts (about 12), or before a failed load (up to 8). */
  engine_log_tail?: string;
  /** While the engine starts: what it is doing. `weights`, `compile`, `cuda_graphs`, `kv_cache` or `starting`. */
  step?: LoadStepName;
  /** The step's own counter (checkpoint shards loaded, CUDA graphs captured); absent when it has none. */
  step_done?: number;
  step_total?: number;
  /** The engine's latest output line, and when it wrote (RFC 3339). */
  last_line?: string;
  last_output_at?: string;
}

export type LoadStepName = 'weights' | 'compile' | 'cuda_graphs' | 'kv_cache' | 'starting';

export interface LastWorking {
  device_ids: string[] | null;
  /** Null: the node did not report them then. */
  overrides: Overrides | null;
  recorded_at: string;
}

export interface ModelSettings extends LoadProgress {
  node_id: string;
  node_status: 'online' | 'offline';
  last_seen: string;
  model: ModelRef;
  /** loading, ready, unloading, pending (unloaded), error or degraded. */
  status: string;
  device_ids: string[] | null;
  /** Null with `overrides_reported: false`: unknown, not none. */
  overrides: Overrides | null;
  overrides_reported: boolean;
  max_model_len: number | null;
  gpus: NodeGpu[];
  can_reload: boolean;
  blocked_reason: string | null;
  last_working: LastWorking | null;
}

export type TaskStatus = 'loading' | 'completed' | 'failed';

export interface ModelTask extends LoadProgress {
  task_id: string;
  node_id: string;
  model: string;
  operation: 'load' | 'reload';
  status: TaskStatus;
  started_at: string;
  error?: string;
  rolled_back: boolean;
  device_ids: string[] | null;
  overrides: Overrides | null;
}

export interface LoadBody {
  device_ids: number[];
  overrides?: Overrides;
}

export interface ReloadBody {
  device_ids?: number[];
  overrides?: Overrides;
}

export interface UnloadResult {
  node_id: string;
  model: string;
  status: 'unloaded';
}

const seg = encodeURIComponent;

function modelPath(nodeId: string, m: ModelRef): string {
  return `/nodes/${seg(nodeId)}/models/${seg(m.bucket)}/${seg(m.name)}/${seg(m.version)}`;
}

export const settingsPath = (nodeId: string, m: ModelRef) => `${modelPath(nodeId, m)}/settings`;
export const nodeGpusPath = (nodeId: string) => `/nodes/${seg(nodeId)}/gpus`;
export const taskPath = (taskId: string) => `/model-tasks/${seg(taskId)}`;

export const loadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: LoadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/load`, body);

export const reloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: ReloadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/reload`, body);

export const unloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef) =>
  api.post<UnloadResult>(`${modelPath(nodeId, m)}/unload`, {});

export const getTask = (api: ConsoleApi, taskId: string, signal?: AbortSignal) =>
  api.get<ModelTask>(taskPath(taskId), undefined, signal);
