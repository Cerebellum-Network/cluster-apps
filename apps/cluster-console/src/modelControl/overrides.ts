/**
 * Pure logic of the model settings screens: the form fields as views onto the
 * runtime's overrides object, the Advanced JSON, validation, and the diff the
 * confirmation lists. No React here.
 *
 * The overrides object is replaced whole by a reload, so what the screens send
 * is always the complete object: the fields plus the Advanced remainder.
 */
import type { Overrides } from '~/api/modelControl';

export type FieldKind = 'int' | 'float' | 'bool' | 'enum';

export interface FieldDef {
  id: string;
  label: string;
  /** The engine's own argument name, or the overrides key. */
  key: string;
  hint?: string;
  path: string[];
  kind: FieldKind;
  /** `vllm` fields show only for a vLLM model; `generic` ones for every runtime. */
  scope: 'generic' | 'vllm';
  min?: number;
  max?: number;
  options?: string[];
  unit?: string;
}

export const FIELDS: FieldDef[] = [
  {
    id: 'maxConcurrency',
    label: 'Capacity at once',
    key: 'maxConcurrency',
    hint: 'Requests served together: the ceiling the console and gateway use',
    path: ['maxConcurrency'],
    kind: 'int',
    scope: 'generic',
    min: 1,
    unit: 'requests',
  },
  {
    id: 'instances',
    label: 'Copies of the model',
    key: 'inference.instances',
    hint: 'Runtime instances inside this model instance',
    path: ['inference', 'instances'],
    kind: 'int',
    scope: 'generic',
    min: 1,
  },
  {
    id: 'maxBatchSize',
    label: 'Max batch size',
    key: 'inference.maxBatchSize',
    path: ['inference', 'maxBatchSize'],
    kind: 'int',
    scope: 'generic',
    min: 1,
  },
  {
    id: 'max_model_len',
    label: 'Max context length',
    key: 'max_model_len',
    path: ['inference', 'vllm', 'max_model_len'],
    kind: 'int',
    scope: 'vllm',
    min: 1,
    unit: 'tokens',
  },
  {
    id: 'gpu_memory_utilization',
    label: 'GPU memory share',
    key: 'gpu_memory_utilization',
    hint: 'Fraction of each GPU the engine may use, above 0 up to 1',
    path: ['inference', 'vllm', 'gpu_memory_utilization'],
    kind: 'float',
    scope: 'vllm',
    min: 0,
    max: 1,
  },
  {
    id: 'max_num_seqs',
    label: 'Sequences at once',
    key: 'max_num_seqs',
    hint: 'The engine’s own limit on requests in flight',
    path: ['inference', 'vllm', 'max_num_seqs'],
    kind: 'int',
    scope: 'vllm',
    min: 1,
  },
  {
    id: 'kv_cache_dtype',
    label: 'KV-cache type',
    key: 'kv_cache_dtype',
    path: ['inference', 'vllm', 'kv_cache_dtype'],
    kind: 'enum',
    scope: 'vllm',
    options: ['auto', 'fp8', 'fp8_e4m3', 'fp8_e5m2'],
  },
  {
    id: 'enforce_eager',
    label: 'Enforce eager',
    key: 'enforce_eager',
    hint: 'Skips CUDA graphs: less memory, slower',
    path: ['inference', 'vllm', 'enforce_eager'],
    kind: 'bool',
    scope: 'vllm',
  },
];

export type FieldValues = Record<string, string>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function getPath(obj: unknown, path: string[]): unknown {
  let cur: unknown = obj;
  for (const k of path) {
    if (!isObject(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** A copy of `obj` with `path` set, creating the blocks on the way. */
export function setPath(obj: Overrides, path: string[], value: unknown): Overrides {
  const [head, ...rest] = path;
  if (rest.length === 0) return { ...obj, [head]: value };
  const child = isObject(obj[head]) ? obj[head] : {};
  return { ...obj, [head]: setPath(child, rest, value) };
}

/** A copy of `obj` without `path`; a block left empty goes too. */
export function deletePath(obj: Overrides, path: string[]): Overrides {
  const [head, ...rest] = path;
  if (!(head in obj)) return obj;
  const out = { ...obj };
  if (rest.length === 0) {
    delete out[head];
    return out;
  }
  const child = obj[head];
  if (!isObject(child)) return obj;
  const next = deletePath(child, rest);
  if (Object.keys(next).length === 0) delete out[head];
  else out[head] = next;
  return out;
}

/** Deep merge: objects merge, anything else on the right wins. */
export function deepMerge(a: Overrides, b: Overrides): Overrides {
  const out: Overrides = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = isObject(v) && isObject(out[k]) ? deepMerge(out[k] as Overrides, v) : v;
  }
  return out;
}

/** The text a field shows for the value an overrides object holds. */
export function fieldText(def: FieldDef, overrides: Overrides | null): string {
  const v = getPath(overrides, def.path);
  if (v === undefined || v === null) return '';
  return String(v);
}

export function fieldsFromOverrides(overrides: Overrides | null): FieldValues {
  const out: FieldValues = {};
  for (const f of FIELDS) out[f.id] = fieldText(f, overrides);
  return out;
}

/** What the fields do not cover: the Advanced JSON starts as this. */
export function extraFromOverrides(overrides: Overrides | null): Overrides {
  let out: Overrides = overrides ? structuredCloneJson(overrides) : {};
  for (const f of FIELDS) out = deletePath(out, f.path);
  out = deletePath(out, ENV_PATH);
  return out;
}

function structuredCloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** The error under a field, or '' when its text is fine (an empty field is unset). */
export function validateField(def: FieldDef, value: string): string {
  const v = value.trim();
  if (v === '') return '';
  switch (def.kind) {
    case 'int': {
      if (!/^-?\d+$/.test(v)) return 'Whole number';
      if (def.min !== undefined && Number(v) < def.min) return `At least ${def.min}`;
      return '';
    }
    case 'float': {
      if (!/^-?(\d+\.?\d*|\.\d+)$/.test(v)) return 'A number';
      const n = Number(v);
      if (def.min !== undefined && n <= def.min) return `More than ${def.min}`;
      if (def.max !== undefined && n > def.max) return `At most ${def.max}`;
      return '';
    }
    case 'bool':
      return v === 'true' || v === 'false' ? '' : 'On or off';
    case 'enum':
      return def.options?.includes(v) ? '' : `One of ${def.options?.join(', ')}`;
  }
}

export function validateFields(values: FieldValues, defs: FieldDef[] = FIELDS): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of defs) {
    const e = validateField(f, values[f.id] ?? '');
    if (e) out[f.id] = e;
  }
  return out;
}

function typed(def: FieldDef, value: string): unknown {
  const v = value.trim();
  switch (def.kind) {
    case 'int':
    case 'float':
      return Number(v);
    case 'bool':
      return v === 'true';
    case 'enum':
      return v;
  }
}

/** The overrides' env block as a plain name → value map (non-text values read as text). */
export function envOf(overrides: Overrides | null | undefined): Record<string, string> {
  const e = getPath(overrides, ENV_PATH);
  return isObject(e) ? Object.fromEntries(Object.entries(e).map(([k, v]) => [k, String(v)])) : {};
}

const TOP_KEYS = ['maxConcurrency', 'engine', 'inference', 'preprocess', 'postprocess'];
const STAGES = ['inference', 'preprocess', 'postprocess'];
const STAGE_KEYS = ['instances', 'maxBatchSize', 'vllm', 'env'];

/** Where the per-model engine environment lives: `{NAME: value}`, edited in its own editor. */
export const ENV_PATH = ['inference', 'env'];

export type Advanced = { ok: true; value: Overrides } | { ok: false; error: string };

/**
 * The Advanced JSON as an object, or why not. It mirrors what the backend
 * refuses (unknown keys, `vllm` outside a stage block, `vllm.model`), and also
 * refuses a key a field above owns, so there is one place to set each value.
 */
export function parseAdvanced(
  textValue: string,
  ownedPaths: string[][] = [...FIELDS.map((f) => f.path), ENV_PATH],
): Advanced {
  const t = textValue.trim();
  if (t === '') return { ok: true, value: {} };
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!isObject(v)) return { ok: false, error: 'Must be a JSON object, like {"inference": {"vllm": {}}}' };
  for (const k of Object.keys(v)) {
    if (!TOP_KEYS.includes(k)) {
      const hint = k === 'vllm' ? ' Put it inside "inference": {"inference": {"vllm": {…}}}.' : '';
      return { ok: false, error: `Unknown key "${k}". Accepted: ${TOP_KEYS.join(', ')}.${hint}` };
    }
  }
  for (const stage of STAGES) {
    const block = v[stage];
    if (block === undefined) continue;
    if (!isObject(block)) return { ok: false, error: `"${stage}" must be an object` };
    for (const k of Object.keys(block)) {
      if (!STAGE_KEYS.includes(k)) {
        return { ok: false, error: `Unknown key "${stage}.${k}". Accepted: ${STAGE_KEYS.join(', ')}.` };
      }
    }
    const vllm = block.vllm;
    if (vllm !== undefined && !isObject(vllm)) return { ok: false, error: `"${stage}.vllm" must be an object` };
    if (isObject(vllm) && 'model' in vllm) {
      return { ok: false, error: `"${stage}.vllm.model" is refused: the weights path is not overridable.` };
    }
  }
  if (v.maxConcurrency !== undefined && typeof v.maxConcurrency !== 'number') {
    return { ok: false, error: '"maxConcurrency" must be a number' };
  }
  for (const p of ownedPaths) {
    if (getPath(v, p) !== undefined) {
      const f = FIELDS.find((x) => x.path.join('.') === p.join('.'));
      const owner = f ? `the “${f.label}” field above` : 'the Engine environment editor';
      return { ok: false, error: `"${p.join('.')}" is set by ${owner}. Remove it here.` };
    }
  }
  return { ok: true, value: v };
}

/** The complete overrides the form stands for: fields, then the Advanced remainder. */
export function buildOverrides(
  values: FieldValues,
  extra: Overrides,
  defs: FieldDef[] = FIELDS,
  env: Record<string, string> = {},
): Overrides {
  let out: Overrides = {};
  if (Object.keys(env).length > 0) out = setPath(out, ENV_PATH, env);
  for (const f of defs) {
    const raw = values[f.id] ?? '';
    if (raw.trim() === '') continue;
    out = setPath(out, f.path, typed(f, raw));
  }
  return deepMerge(out, extra);
}

/** Whether the overrides of a model say it runs on vLLM: some stage has a `vllm` block. */
export function hasVllmBlock(overrides: Overrides | null | undefined): boolean {
  return STAGES.some((s) => getPath(overrides, [s, 'vllm']) !== undefined);
}

/**
 * Whether to treat the model as vLLM. Known from its overrides (a `vllm` block)
 * or from a reported `max_model_len`; false means unknown, not "not vLLM".
 */
export function isVllm(overrides: Overrides | null | undefined, maxModelLen?: number | null): boolean {
  return hasVllmBlock(overrides) || (maxModelLen !== null && maxModelLen !== undefined && maxModelLen > 0);
}

export interface Change {
  /** Dotted path in the overrides, or `gpus`. */
  path: string;
  label: string;
  from: unknown;
  to: unknown;
}

/** Leaf values of an object by dotted path (arrays are leaves). */
export function flatten(obj: unknown, prefix = ''): Record<string, unknown> {
  if (!isObject(obj)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (isObject(v) && Object.keys(v).length > 0) Object.assign(out, flatten(v, p));
    else out[p] = v;
  }
  return out;
}

export function labelOf(path: string): string {
  const f = FIELDS.find((x) => x.path.join('.') === path);
  const env = ENV_PATH.join('.') + '.';
  return f ? f.label : path.startsWith(env) ? `Environment ${path.slice(env.length)}` : path;
}

/** Every leaf that differs between two overrides objects, in path order; a leaf with no override shows what runs (`effective`) as its "from". */
export function diffOverrides(
  current: Overrides | null,
  next: Overrides,
  /** What runs for a path with no override set, by dotted path (the reported `max_model_len`). */
  effective: Readonly<Record<string, unknown>> = {},
): Change[] {
  const a = flatten(current ?? {});
  const b = flatten(next);
  const paths = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
  const out: Change[] = [];
  for (const path of paths) {
    if (JSON.stringify(a[path]) === JSON.stringify(b[path])) continue;
    out.push({ path, label: labelOf(path), from: a[path] ?? effective[path], to: b[path] });
  }
  return out;
}

/** The values the node reports as running where no override is set, by dotted override path. */
export function runningValues(s: { max_model_len: number | null }): Record<string, unknown> {
  return s.max_model_len
    ? { [FIELDS.find((f) => f.id === 'max_model_len')?.path.join('.') as string]: s.max_model_len }
    : {};
}

/** `0–3`, `0, 2, 5–6`: numbers in runs. */
export function formatDevices(ids: Array<string | number> | null | undefined): string {
  if (!ids || ids.length === 0) return 'none';
  const nums = ids.map(Number);
  if (nums.some((n) => Number.isNaN(n))) return ids.join(', ');
  const sorted = Array.from(new Set(nums)).sort((x, y) => x - y);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(j - i >= 1 ? `${sorted[i]}${j - i === 1 ? ', ' : '–'}${sorted[j]}` : `${sorted[i]}`);
    i = j + 1;
  }
  return runs.join(', ');
}

/** GPU sets are equal as sets. */
export function sameDevices(a: string[] | null | undefined, b: string[] | null | undefined): boolean {
  const x = Array.from(new Set((a ?? []).map(String))).sort();
  const y = Array.from(new Set((b ?? []).map(String))).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

export function toDeviceNumbers(ids: string[]): number[] {
  return ids.map(Number).sort((x, y) => x - y);
}

/** How a value reads in a diff line. */
export function showValue(v: unknown): string {
  if (v === undefined || v === null) return 'default';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export interface Plan {
  /** What the reload sends; a key left out keeps the current value. */
  body: { device_ids?: number[]; overrides?: Overrides };
  changes: Change[];
  gpuChange: { from: string[]; to: string[] } | null;
  /** Nothing differs from what runs now. */
  empty: boolean;
}

/**
 * What an Apply on the settings screen does. `device_ids` and `overrides` go
 * only when they changed: leaving `overrides` out keeps what runs, which
 * matters when the node does not report them (`current` null).
 */
export function planReload(input: {
  currentDevices: string[] | null;
  currentOverrides: Overrides | null;
  devices: string[];
  overrides: Overrides;
  /** What runs where no override is set, by dotted path; see `diffOverrides`. */
  effective?: Readonly<Record<string, unknown>>;
}): Plan {
  const gpuChanged = !sameDevices(input.currentDevices, input.devices);
  const changes = diffOverrides(input.currentOverrides, input.overrides, input.effective);
  const overridesChanged = changes.length > 0;
  const body: Plan['body'] = {};
  if (gpuChanged) body.device_ids = toDeviceNumbers(input.devices);
  if (overridesChanged) body.overrides = input.overrides;
  return {
    body,
    changes,
    gpuChange: gpuChanged ? { from: input.currentDevices ?? [], to: input.devices } : null,
    empty: !gpuChanged && !overridesChanged,
  };
}
