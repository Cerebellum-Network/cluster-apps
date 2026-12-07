/**
 * Pure logic of the model settings screens: the form fields as views onto the
 * runtime's overrides object, the Advanced JSON, validation, and the diff the
 * confirmation lists. No React here.
 *
 * The overrides object is replaced whole by a reload, so what the screens send
 * is always the complete object: the fields plus the Advanced remainder.
 */
import type { Overrides } from '~/api/modelControl';

export type FieldKind = 'int' | 'float' | 'bool' | 'enum' | 'string';

export interface FieldDef {
  id: string;
  label: string;
  /** The engine's own argument name, or the overrides key. */
  key: string;
  hint?: string;
  path: string[];
  kind: FieldKind;
  /** The text a field shows when empty: what the engine runs with, if its schema says. */
  placeholder?: string;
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
    min: 1,
  },
  {
    id: 'maxBatchSize',
    label: 'Max batch size',
    key: 'inference.maxBatchSize',
    path: ['inference', 'maxBatchSize'],
    kind: 'int',
    min: 1,
  },
];

/** The engine settings the console knows by role; the node's schema names the argument that fills each. */
const ROLE_FIELDS: Array<Pick<FieldDef, 'label' | 'hint' | 'kind' | 'min' | 'max' | 'unit'> & { role: string }> = [
  { role: 'context', label: 'Max context length', kind: 'int', min: 1, unit: 'tokens' },
  {
    role: 'memory',
    label: 'GPU memory share',
    hint: 'Fraction of each GPU the engine may use, above 0 up to 1',
    kind: 'float',
    min: 0,
    max: 1,
  },
  {
    role: 'concurrency',
    label: 'Sequences at once',
    hint: 'The engine’s own limit on requests in flight',
    kind: 'int',
    min: 1,
  },
  { role: 'kv_cache_dtype', label: 'KV-cache type', kind: 'enum' },
  { role: 'eager', label: 'CUDA graphs off', hint: 'Less memory, slower', kind: 'bool' },
];

/** The part of an engine schema the settings rows read. */
export interface EngineRoleSchema {
  roles?: Partial<Record<string, string>>;
  args?: Array<{ name: string; default?: unknown; help?: string; choices?: unknown[] | null }>;
}

const sameArg = (a: string, b: string) => a.replace(/-/g, '_').toLowerCase() === b.replace(/-/g, '_').toLowerCase();

/**
 * The engine rows for a model: one per role the schema names, writing
 * `inference.<framework>.<argument>`. No framework or no roles (an old node,
 * a schema not loaded yet): none. Choices, default and help come from the
 * schema argument of that name.
 */
export function engineFields(
  framework: string | null | undefined,
  schema: EngineRoleSchema | null | undefined,
): FieldDef[] {
  const roles = schema?.roles;
  if (!framework || !roles) return [];
  const out: FieldDef[] = [];
  for (const r of ROLE_FIELDS) {
    const arg = roles[r.role];
    if (!arg) continue;
    const spec = schema?.args?.find((a) => sameArg(a.name, arg));
    const choices = (spec?.choices ?? []).map(String);
    const def = spec?.default;
    out.push({
      id: r.role,
      label: r.label,
      key: arg,
      hint: spec?.help ?? r.hint,
      path: ['inference', framework, arg],
      kind: r.kind === 'enum' && choices.length === 0 ? 'string' : r.kind,
      min: r.min,
      max: r.max,
      unit: r.unit,
      options: r.kind === 'enum' && choices.length > 0 ? choices : undefined,
      placeholder: def === undefined || def === null ? undefined : String(def),
    });
  }
  return out;
}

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

export function fieldsFromOverrides(overrides: Overrides | null, defs: FieldDef[] = FIELDS): FieldValues {
  const out: FieldValues = {};
  for (const f of defs) out[f.id] = fieldText(f, overrides);
  return out;
}

/** What the fields do not cover: the Advanced JSON starts as this. */
export function extraFromOverrides(overrides: Overrides | null, defs: FieldDef[] = FIELDS): Overrides {
  let out: Overrides = overrides ? structuredCloneJson(overrides) : {};
  for (const f of defs) out = deletePath(out, f.path);
  out = deletePath(out, ENV_PATH);
  out = deletePath(out, FRAMEWORK_PATH);
  return out;
}

/** The environment-variable prefixes each engine owns; everything else (`NCCL_*`, `CUDA_*`, ...) is not the engine's. */
export const ENGINE_ENV_PREFIXES: Record<string, readonly string[]> = {
  vllm: ['VLLM_'],
  sglang: ['SGLANG_', 'SGL_'],
};

/** `env` without the variables owned by `engine`, the one being switched away from. */
export function withoutEngineEnv(env: Record<string, string>, engine: string | undefined): Record<string, string> {
  const prefixes = (engine && ENGINE_ENV_PREFIXES[engine]) || [];
  return Object.fromEntries(Object.entries(env).filter(([name]) => !prefixes.some((p) => name.startsWith(p))));
}

/** `overrides` without the argument blocks of `engines`, in every stage: what is left of another engine's settings is nothing. */
export function withoutEngineBlocks(overrides: Overrides, engines: readonly string[]): Overrides {
  let out = overrides;
  for (const stage of STAGES) for (const e of engines) out = deletePath(out, [stage, e]);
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
    case 'string':
      return '';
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
    case 'string':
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
/** Stage keys that are settings; the one other key a stage takes is the model's engine block. */
const STAGE_KEYS = ['instances', 'maxBatchSize', 'env'];
/** The engine block accepted when the model's framework is not known: the backend knows `vllm` only until the node reports more. */
export const DEFAULT_FRAMEWORK = 'vllm';

/** Where the per-model engine environment lives: `{NAME: value}`, edited in its own editor. */
export const ENV_PATH = ['inference', 'env'];

/** Which engine runs the model, when its package carries more than one: set by the Engine selector, not by a field or the Advanced JSON. */
export const FRAMEWORK_PATH = ['framework'];

export type Advanced = { ok: true; value: Overrides } | { ok: false; error: string };

/**
 * The Advanced JSON as an object, or why not. It mirrors what the backend
 * refuses (unknown keys, an engine block outside a stage, an engine other than the model's
 * `framework` (`vllm` when it is not known), `model` in an engine block), and also
 * refuses a key a field above owns, so there is one place to set each value.
 */
export function parseAdvanced(
  textValue: string,
  defs: FieldDef[] = FIELDS,
  framework: string | null | undefined = undefined,
): Advanced {
  const engineName = framework || DEFAULT_FRAMEWORK;
  const ownedPaths = [...defs.map((f) => f.path), ENV_PATH];
  const t = textValue.trim();
  if (t === '') return { ok: true, value: {} };
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!isObject(v)) return { ok: false, error: 'Must be a JSON object, like {"inference": {"instances": 2}}' };
  for (const k of Object.keys(v)) {
    if (k === 'framework') {
      return { ok: false, error: '"framework" is set by the Engine selector above. Remove it here.' };
    }
    if (!TOP_KEYS.includes(k)) {
      const hint = isObject(v[k]) ? ` Engine arguments go inside a stage: {"inference": {"${engineName}": {…}}}.` : '';
      return { ok: false, error: `Unknown key "${k}". Accepted: ${TOP_KEYS.join(', ')}.${hint}` };
    }
  }
  for (const stage of STAGES) {
    const block = v[stage];
    if (block === undefined) continue;
    if (!isObject(block)) return { ok: false, error: `"${stage}" must be an object` };
    for (const [k, engine] of Object.entries(block)) {
      if (STAGE_KEYS.includes(k)) continue;
      if (k !== engineName) {
        return {
          ok: false,
          error: `"${stage}.${k}" is not accepted: this model runs ${engineName}, so the engine block is "${stage}.${engineName}". Other keys: ${STAGE_KEYS.join(', ')}.`,
        };
      }
      if (!isObject(engine)) {
        return { ok: false, error: `"${stage}.${k}" must be an object of ${engineName} arguments.` };
      }
      if ('model' in engine) {
        return { ok: false, error: `"${stage}.${k}.model" is refused: the weights path is not overridable.` };
      }
    }
  }
  if (v.maxConcurrency !== undefined && typeof v.maxConcurrency !== 'number') {
    return { ok: false, error: '"maxConcurrency" must be a number' };
  }
  for (const p of ownedPaths) {
    if (getPath(v, p) !== undefined) {
      const f = defs.find((x) => x.path.join('.') === p.join('.'));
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
  /** The engine to run (`overrides.framework`); none: the package's own. */
  framework?: string | null,
): Overrides {
  let out: Overrides = {};
  if (framework) out = setPath(out, FRAMEWORK_PATH, framework);
  if (Object.keys(env).length > 0) out = setPath(out, ENV_PATH, env);
  for (const f of defs) {
    const raw = values[f.id] ?? '';
    if (raw.trim() === '') continue;
    out = setPath(out, f.path, typed(f, raw));
  }
  return deepMerge(out, extra);
}

export interface Change {
  /** Dotted path in the overrides, or `gpus`. */
  path: string;
  label: string;
  from: unknown;
  to: unknown;
}

/**
 * What the Engine selector offers and what the settings follow.
 * `running` is the engine the model runs on; `selected` the one picked here, null while the
 * running one stands. `framework` is the one the settings panel is for: `selected ?? running`.
 * The selector shows only for a model whose package carries more than one engine.
 */
export interface EngineChoice {
  available: string[];
  running: string | undefined;
  framework: string | undefined;
  /** Another engine than the running one is picked: nothing of the running engine's settings carries over. */
  switching: boolean;
  show: boolean;
}

export function engineChoice(
  s: { engine?: { framework: string } | null; framework?: string | null; available_engines?: string[] | null },
  selected: string | null,
): EngineChoice {
  const available = s.available_engines ?? [];
  const running = s.engine?.framework ?? s.framework ?? undefined;
  const picked = selected !== null && selected !== running ? selected : null;
  return {
    available,
    running,
    framework: picked ?? running,
    switching: picked !== null,
    show: available.length > 1,
  };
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

export function labelOf(path: string, defs: FieldDef[] = FIELDS): string {
  if (path === FRAMEWORK_PATH.join('.')) return 'Engine';
  const f = defs.find((x) => x.path.join('.') === path);
  const env = ENV_PATH.join('.') + '.';
  return f ? f.label : path.startsWith(env) ? `Environment ${path.slice(env.length)}` : path;
}

/** Every leaf that differs between two overrides objects, in path order; a leaf with no override shows what runs (`effective`) as its "from". */
export function diffOverrides(
  current: Overrides | null,
  next: Overrides,
  /** What runs for a path with no override set, by dotted path (the reported `max_model_len`). */
  effective: Readonly<Record<string, unknown>> = {},
  defs: FieldDef[] = FIELDS,
): Change[] {
  const a = flatten(current ?? {});
  const b = flatten(next);
  const paths = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
  const out: Change[] = [];
  for (const path of paths) {
    if (JSON.stringify(a[path]) === JSON.stringify(b[path])) continue;
    out.push({ path, label: labelOf(path, defs), from: a[path] ?? effective[path], to: b[path] });
  }
  return out;
}

/** The values the node reports as running where no override is set, by dotted override path. */
export function runningValues(s: { max_model_len: number | null }, defs: FieldDef[] = FIELDS): Record<string, unknown> {
  const context = defs.find((f) => f.id === 'context');
  // The node reports the context window as `max_model_len` for every engine.
  return s.max_model_len && context ? { [context.path.join('.')]: s.max_model_len } : {};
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
  defs?: FieldDef[];
}): Plan {
  const gpuChanged = !sameDevices(input.currentDevices, input.devices);
  const changes = diffOverrides(input.currentOverrides, input.overrides, input.effective, input.defs);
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
