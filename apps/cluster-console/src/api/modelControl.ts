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

export type LoadPhase = 'downloading' | 'loading' | 'error';

/** Weights fetched against expected, in bytes; the total is an estimate, so `done` can pass it. */
export interface LoadDownload {
  done: number;
  total: number;
}

/** What the engine is doing while it starts. `done` and `total` come together, only when the step has a counter. */
export interface LoadStep {
  name: 'weights' | 'compile' | 'cuda_graphs' | 'kv_cache' | 'starting';
  done?: number;
  total?: number;
}

/** What the engine wrote. After a failed load only `log_tail` and `last_line` are known: no `last_output_at`. */
export interface LoadEngine {
  last_line: string;
  /** RFC 3339. */
  last_output_at?: string;
  /** The engine's last lines. */
  log_tail: string;
}

/** A model's load: present only while a load runs or after a failed one (ddc-node PR #1607). */
export interface ModelLoad {
  phase: LoadPhase;
  /** RFC 3339, when the phase began. */
  started_at: string;
  /** Only while downloading. */
  download?: LoadDownload;
  /** When the engine reports one. */
  step?: LoadStep;
  /** When the node captures the engine's output. */
  engine?: LoadEngine;
}

/** Where a model is in its load, as the node reports it. Absent from an older node, and from a ready model. */
export interface LoadProgress {
  load?: ModelLoad;
}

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
export const taskPath = (taskId: string) => `/models/tasks/${seg(taskId)}`;

export const loadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: LoadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/load`, body);

export const reloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: ReloadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/reload`, body);

export const unloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef) =>
  api.post<UnloadResult>(`${modelPath(nodeId, m)}/unload`, {});

export const getTask = (api: ConsoleApi, taskId: string, signal?: AbortSignal) =>
  api.get<ModelTask>(taskPath(taskId), undefined, signal);
