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
  /** A failed model: what went wrong in words, and the raw text behind it (for a tooltip). */
  error?: string;
  error_detail?: string;
}

/** An engine's arguments by name; values are whatever the engine holds (numbers, text, flags, lists, objects). */
export type EngineArgs = Record<string, unknown>;

/**
 * What the node says about the engine behind a model. Engine-neutral: the
 * console shows whatever is reported and does not know any framework. An older
 * node sends none of it.
 */
export interface EngineReport {
  engine?: { framework: string; version?: string };
  /** What the runtime handed the engine (model defaults, overrides and derived values). */
  engine_config?: EngineArgs;
  /** Every argument the engine started with, its own defaults included; absent when the engine does not report it. */
  engine_config_resolved?: EngineArgs;
  /** The per-model environment applied to the engine process. */
  engine_env?: Record<string, string>;
  /** The engine the model runs on (the package's own, or the one `overrides.framework` chose). */
  framework?: string | null;
  /** The engines the package carries arguments for: the values `overrides.framework` takes. Empty when not reported. */
  available_engines?: string[];
}

/** One argument of an engine, from the node's schema. */
export interface EngineArg {
  name: string;
  type: string;
  default?: unknown;
  help?: string;
  /** The values the argument accepts, when it is a fixed set. */
  choices?: unknown[] | null;
  /** `backend`: the inference backend consumes it itself and does not pass it to the engine. */
  source?: string;
}

/** One environment variable the engine reads, from the node's schema. */
export interface EngineEnvVar {
  name: string;
  default?: unknown;
  help?: string;
  /** False when this node would refuse it (its name is outside the allowed prefixes). */
  allowed?: boolean;
  /** True when the runtime sets it for the engine itself: this node refuses an override. */
  reserved?: boolean;
}

/** `GET /nodes/:id/engines/:framework/args`: what can be configured for an engine and which env names this node accepts. */
export interface EngineSchema {
  args: EngineArg[];
  env: EngineEnvVar[];
  /** Env names must start with one of these; empty: the node did not say. */
  allowed_prefixes: string[];
  /** Which of the engine's own arguments plays each role (context, memory, concurrency, kv_cache_dtype, eager); absent: an older node. */
  roles?: Record<string, string>;
}

export interface LastWorking {
  device_ids: string[] | null;
  /** Null: the node did not report them then. */
  overrides: Overrides | null;
  recorded_at: string;
}

/** The last settings change the node applied to a model, kept until the next one. */
export interface LastChange {
  /** RFC 3339. */
  at: string;
  requested?: { overrides?: Overrides | null; device_ids?: string[] | null } | null;
  result: 'applied' | 'failed' | 'rolled_back';
  error?: string;
  error_detail?: string;
}

export interface ModelSettings extends LoadProgress, EngineReport {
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
  /** Absent on a node that does not record it. */
  last_change?: LastChange | null;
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
export const engineArgsPath = (nodeId: string, framework: string) =>
  `/nodes/${seg(nodeId)}/engines/${seg(framework)}/args`;
export const taskPath = (taskId: string) => `/models/tasks/${seg(taskId)}`;

export const loadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: LoadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/load`, body);

export const reloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef, body: ReloadBody) =>
  api.post<ModelTask>(`${modelPath(nodeId, m)}/reload`, body);

export const unloadModel = (api: ConsoleApi, nodeId: string, m: ModelRef) =>
  api.post<UnloadResult>(`${modelPath(nodeId, m)}/unload`, {});

export const getTask = (api: ConsoleApi, taskId: string, signal?: AbortSignal) =>
  api.get<ModelTask>(taskPath(taskId), undefined, signal);

const named = <T extends { name: string }>(list: unknown): T[] =>
  Array.isArray(list) ? list.filter((a): a is T => typeof a?.name === 'string' && a.name !== '') : [];

const isStringMap = (v: unknown): v is Record<string, string> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string');

/** The schema from the backend's body; an older body that is just the list of arguments reads as arguments only. */
export function engineSchemaFrom(body: unknown): EngineSchema {
  const b = Array.isArray(body) ? { args: body } : ((body ?? {}) as Partial<Record<keyof EngineSchema, unknown>>);
  const prefixes = Array.isArray(b.allowed_prefixes) ? b.allowed_prefixes.filter((p) => typeof p === 'string') : [];
  const roles = isStringMap(b.roles) ? b.roles : undefined;
  return {
    args: named<EngineArg>(b.args),
    env: named<EngineEnvVar>(b.env),
    allowed_prefixes: prefixes as string[],
    ...(roles ? { roles } : {}),
  };
}

export const getEngineSchema = async (api: ConsoleApi, nodeId: string, framework: string, signal?: AbortSignal) =>
  engineSchemaFrom(await api.get<unknown>(engineArgsPath(nodeId, framework), undefined, signal));
