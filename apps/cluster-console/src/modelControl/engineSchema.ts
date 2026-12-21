/**
 * Pure logic of the engine editors, driven by whatever the node's schema says:
 * name search, value typing and validation, the environment rows, the
 * autocomplete in the Advanced JSON and the "arguments in effect" table. It
 * knows no framework, provider or model.
 */
import type { EngineArg, EngineArgs, EngineEnvVar, EngineSchema, Overrides } from '~/api/modelControl';

import { getPath, setPath } from './overrides';

export const EMPTY_SCHEMA: EngineSchema = { args: [], env: [], allowed_prefixes: [] };

/** Anything with a name that a list can search: an argument or an environment variable. */
export interface Entry {
  name: string;
  default?: unknown;
  help?: string;
  /** `backend`: handled by the inference backend, not passed to the engine. */
  source?: string;
}

/** `max-model-len` and `max_model_len` are the same argument. */
export const normalizeName = (name: string) => name.trim().replace(/-/g, '_').toLowerCase();

export const findArg = (schema: Pick<EngineSchema, 'args'>, name: string): EngineArg | undefined => {
  const n = normalizeName(name);
  return schema.args.find((a) => normalizeName(a.name) === n);
};

/** How a value reads in a list or placeholder: text as is, anything else as JSON; `null` has no text. */
export function showArg(v: unknown): string {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** Entries whose name or help matches, name matches first (prefix, then contains, then help); all of them for an empty query. */
export function searchEntries<T extends Entry>(entries: readonly T[], query: string, limit = Infinity): T[] {
  const q = query.trim().toLowerCase();
  if (q === '') return entries.slice(0, limit);
  const rank = (e: T) => {
    const n = e.name.toLowerCase();
    if (n.startsWith(q)) return 0;
    if (n.includes(q)) return 1;
    return (e.help ?? '').toLowerCase().includes(q) ? 2 : 3;
  };
  return entries
    .map((e) => [rank(e), e] as const)
    .filter(([r]) => r < 3)
    .sort((a, b) => a[0] - b[0])
    .slice(0, limit)
    .map(([, e]) => e);
}

// ---- argument values --------------------------------------------------------

export type ArgKind = 'bool' | 'int' | 'float' | 'string' | 'other';

/** The kind of value an argument takes, from its schema type text ("int", "Optional[float]", "bool", "str"); `other` is anything the console does not check. */
export function argKind(type: string | undefined): ArgKind {
  const tokens = (type ?? '').toLowerCase().match(/[a-z]+/g) ?? [];
  const t = tokens.filter((x) => !['optional', 'union', 'none', 'null', 'literal'].includes(x));
  if (t.length === 0 || t.some((x) => ['list', 'dict', 'tuple', 'set', 'json', 'mapping', 'sequence'].includes(x))) {
    return 'other';
  }
  const has = (...w: string[]) => t.some((x) => w.includes(x));
  const num = has('int', 'integer', 'float', 'number', 'double');
  if (has('bool', 'boolean'))
    return t.length === 1 || t.every((x) => ['bool', 'boolean'].includes(x)) ? 'bool' : 'other';
  if (num && has('str', 'string')) return 'other';
  if (has('float', 'number', 'double')) return 'float';
  if (has('int', 'integer')) return 'int';
  if (has('str', 'string')) return 'string';
  return 'other';
}

const choiceTexts = (arg: Pick<EngineArg, 'choices'>) => (arg.choices ?? []).map((c) => String(c));

/** Why a value is not right for an argument, or '' (null is "unset" and always fine). */
export function validateArgValue(arg: EngineArg, v: unknown): string {
  if (v === null) return '';
  const choices = choiceTexts(arg);
  if (choices.length > 0 && !choices.includes(String(v))) return `One of ${choices.join(', ')}`;
  switch (argKind(arg.type)) {
    case 'bool':
      return typeof v === 'boolean' ? '' : 'On or off (true or false)';
    case 'int':
      return typeof v === 'number' && Number.isInteger(v) ? '' : 'Whole number';
    case 'float':
      return typeof v === 'number' ? '' : 'A number';
    case 'string':
      return typeof v === 'string' ? '' : 'Text';
    default:
      return '';
  }
}

export type ArgInput = { ok: true; value: unknown } | { ok: false; error: string };

/** The typed value an argument's input text stands for, or why not. */
export function parseArgInput(arg: EngineArg | undefined, raw: string): ArgInput {
  const t = raw.trim();
  if (t === '') return { ok: false, error: 'Enter a value' };
  const kind = argKind(arg?.type);
  let value: unknown = t;
  if (kind === 'bool') value = t === 'true' ? true : t === 'false' ? false : t;
  else if (kind === 'int' || kind === 'float') value = /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : t;
  else if (kind === 'other' || !arg) {
    try {
      value = JSON.parse(t);
    } catch {
      value = t;
    }
  }
  const error = arg ? validateArgValue(arg, value) : '';
  return error ? { ok: false, error } : { ok: true, value };
}

export interface ArgIssue {
  /** Dotted path in the overrides. */
  path: string;
  message: string;
}

const STAGES = ['inference', 'preprocess', 'postprocess'];

/**
 * What is wrong with the engine arguments in the overrides (`<stage>.<framework>`
 * blocks): names the engine does not have, values of the wrong type. Nothing
 * when the schema is empty: without it the console cannot tell.
 */
export function validateArgs(overrides: Overrides, framework: string | undefined, schema: EngineSchema): ArgIssue[] {
  if (!framework || schema.args.length === 0) return [];
  const out: ArgIssue[] = [];
  for (const stage of STAGES) {
    const block = getPath(overrides, [stage, framework]);
    if (typeof block !== 'object' || block === null || Array.isArray(block)) continue;
    for (const [name, v] of Object.entries(block)) {
      const path = `${stage}.${framework}.${name}`;
      const arg = findArg(schema, name);
      if (!arg) {
        out.push({ path, message: `“${name}” is not an argument of ${framework}.${nearMiss(schema, name)}` });
        continue;
      }
      const message = validateArgValue(arg, v);
      if (message) out.push({ path, message: `“${name}”: ${message}` });
    }
  }
  return out;
}

/** Edit distance, for "did you mean". */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function nearMiss(schema: Pick<EngineSchema, 'args'>, name: string): string {
  const n = normalizeName(name);
  let best: { name: string; d: number } | null = null;
  for (const a of schema.args) {
    const d = distance(n, normalizeName(a.name));
    if (d <= 2 && (!best || d < best.d)) best = { name: a.name, d };
  }
  return best ? ` Did you mean ${best.name}?` : '';
}

/** Advanced JSON text with `<stage>.<framework>.<name>` set to `value`; null when the text is not a JSON object. */
export function withArg(advanced: string, framework: string, name: string, value: unknown, stage = 'inference') {
  let obj: unknown = {};
  if (advanced.trim() !== '') {
    try {
      obj = JSON.parse(advanced);
    } catch {
      return null;
    }
  }
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return null;
  return JSON.stringify(setPath(obj as Overrides, [stage, framework, name], value), null, 2);
}

// ---- environment ------------------------------------------------------------

export interface EnvRow {
  /** Stable across edits, for the list key. */
  id: number;
  name: string;
  value: string;
}

export const envRowsFrom = (env: Record<string, string>, nextId = 0): EnvRow[] =>
  Object.entries(env).map(([name, value], i) => ({ id: nextId + i, name, value }));

/** The names the runtime sets for the engine itself: an override of one is refused. */
export const reservedNames = (env: readonly EngineEnvVar[]): Set<string> =>
  new Set(env.filter((e) => e.reserved).map((e) => e.name));

/** Variables worth offering as examples: the node accepts them and the runtime does not own them, in the schema's order. */
export const envExamples = (env: readonly EngineEnvVar[], limit: number): EngineEnvVar[] =>
  env.filter((e) => e.allowed !== false && !e.reserved).slice(0, limit);

/** `Only VLLM_, NCCL_ are allowed on this node`; '' when the name is fine. */
export function validateEnvName(
  name: string,
  prefixes: readonly string[],
  reserved: ReadonlySet<string> = new Set(),
): string {
  const n = name.trim();
  if (n === '') return 'Enter a name';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return 'Letters, digits and underscores only';
  if (reserved.has(n)) return `${n} is set by the runtime`;
  if (prefixes.length > 0 && !prefixes.some((p) => n.startsWith(p))) {
    return `Only ${prefixes.join(', ')} are allowed on this node`;
  }
  return '';
}

/** Errors by row id. A row with neither name nor value is a blank row and is ignored, not an error. */
export function validateEnvRows(
  rows: readonly EnvRow[],
  prefixes: readonly string[],
  reserved: ReadonlySet<string> = new Set(),
): Record<number, string> {
  const out: Record<number, string> = {};
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.name.trim() === '' && r.value === '') continue;
    const name = r.name.trim();
    const e = validateEnvName(r.name, prefixes, reserved) || (seen.has(name) ? 'Already set in another row' : '');
    seen.add(name);
    if (e) out[r.id] = e;
    else if (r.value === '') out[r.id] = 'Enter a value';
  }
  return out;
}

/** The env map the rows stand for (blank rows left out). Call only when the rows are valid. */
export function envFromRows(rows: readonly EnvRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) if (r.name.trim() !== '') out[r.name.trim()] = r.value;
  return out;
}

/** Whether a row differs from what runs now: a new name or another value. */
export const envRowChanged = (r: EnvRow, running: Record<string, string>) =>
  r.name.trim() !== '' && running[r.name.trim()] !== r.value;

// ---- Advanced JSON autocomplete ---------------------------------------------

export interface KeyContext {
  /** Where the key's text starts and ends in the JSON. */
  start: number;
  end: number;
  /** The text before the cursor, and the whole key. */
  prefix: string;
  word: string;
  /** The key has its closing quote. */
  closed: boolean;
}

/** The JSON object key the cursor is in, or null when it is not in one (a value, a bracket, outside any string). */
export function keyAtCursor(text: string, pos: number): KeyContext | null {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const before = text.slice(lineStart, pos);
  if (((before.match(/"/g) ?? []).length & 1) === 0) return null;
  const start = lineStart + before.lastIndexOf('"') + 1;
  const lead = text.slice(0, start - 1).trimEnd();
  if (!lead.endsWith('{') && !lead.endsWith(',')) return null;
  const lineEnd = text.indexOf('\n', pos);
  const stop = lineEnd === -1 ? text.length : lineEnd;
  const close = text.indexOf('"', pos);
  const closed = close !== -1 && close <= stop;
  const end = closed ? close : pos;
  return { start, end, prefix: text.slice(start, pos), word: text.slice(start, end), closed };
}

/** The text with the key replaced by `name` (and its closing quote added), and where the cursor goes. */
export function insertKey(text: string, ctx: KeyContext, name: string): { text: string; cursor: number } {
  const tail = ctx.closed ? text.slice(ctx.end) : `"${text.slice(ctx.end)}`;
  const head = text.slice(0, ctx.start) + name;
  return { text: head + tail, cursor: head.length + 1 };
}

// ---- Engine arguments in effect --------------------------------------------

export type ArgMarker = 'set' | 'non-default' | null;

export interface ArgRow {
  name: string;
  value: string;
  marker: ArgMarker;
}

/**
 * The table of "Engine arguments in effect": the resolved arguments (the
 * engine's own defaults included), else what the runtime handed it. A value is
 * marked `set` when we set it (it is in the config handed to the engine or in
 * the overrides' engine block) and `non-default` when the schema's default
 * differs.
 */
export function engineArgRows(input: {
  resolved?: EngineArgs | null;
  config?: EngineArgs | null;
  overrides?: Overrides | null;
  framework?: string;
  schema?: Pick<EngineSchema, 'args'>;
}): ArgRow[] {
  const source = input.resolved ?? input.config ?? {};
  const ours = new Set(Object.keys(input.config ?? {}).map(normalizeName));
  for (const stage of STAGES) {
    const block = input.framework ? getPath(input.overrides, [stage, input.framework]) : undefined;
    if (typeof block === 'object' && block !== null) for (const k of Object.keys(block)) ours.add(normalizeName(k));
  }
  return Object.entries(source)
    .map(([name, v]): ArgRow => {
      const arg = input.schema ? findArg(input.schema, name) : undefined;
      const differs = !!arg && 'default' in arg && JSON.stringify(arg.default ?? null) !== JSON.stringify(v ?? null);
      return {
        name,
        value: v === undefined || v === null ? 'null' : showArg(v),
        marker: ours.has(normalizeName(name)) ? 'set' : differs ? 'non-default' : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What a field's "Running now" cell shows where the field has no override: the engine's resolved value under the field's own argument name. */
export function resolvedText(resolved: EngineArgs | null | undefined, key: string): string | undefined {
  if (!resolved || !(key in resolved)) return undefined;
  const v = resolved[key];
  return v === null || v === undefined ? undefined : showArg(v);
}

/** Where a default shown as "Running now" comes from: `model` (the model's own file or the runtime put it in the engine's config) or `engine` (only the engine's resolved defaults have it). */
export type ResolvedFrom = 'model' | 'engine';

export interface Resolved {
  text: string;
  from: ResolvedFrom;
}

export function resolvedValue(
  resolved: EngineArgs | null | undefined,
  config: EngineArgs | null | undefined,
  key: string,
): Resolved | undefined {
  const text = resolvedText(resolved, key);
  if (text === undefined) return undefined;
  return { text, from: config && key in config ? 'model' : 'engine' };
}

export const RESOLVED_WORDS: Record<ResolvedFrom, string> = { model: 'model default', engine: 'engine default' };
