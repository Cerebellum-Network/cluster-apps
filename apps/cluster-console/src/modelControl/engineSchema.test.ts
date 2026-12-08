import { describe, expect, it } from 'vitest';

import { engineSchemaFrom, type EngineSchema } from '../api/modelControl';

import {
  argKind,
  engineArgRows,
  envExamples,
  envFromRows,
  envRowChanged,
  envRowsFrom,
  insertKey,
  keyAtCursor,
  parseArgInput,
  reservedNames,
  resolvedText,
  resolvedValue,
  searchEntries,
  validateArgs,
  validateEnvName,
  validateEnvRows,
  withArg,
} from './engineSchema';
import { buildOverrides, diffOverrides, envOf, extraFromOverrides, parseAdvanced } from './overrides';

const schema: EngineSchema = {
  args: [
    { name: 'alpha_limit', type: 'int', default: 4, help: 'How many alphas' },
    { name: 'beta_ratio', type: 'Optional[float]', default: 0.5, help: 'Share of beta' },
    { name: 'gamma_mode', type: 'str', default: 'auto', help: 'Mode', choices: ['auto', 'fast'] },
    { name: 'delta_flag', type: 'bool', default: false },
  ],
  env: [{ name: 'FOO_LEVEL', default: '1', help: 'Verbosity' }],
  allowed_prefixes: ['FOO_', 'BAR_'],
};

describe('engineSchemaFrom', () => {
  it('reads the three parts and drops nameless entries', () => {
    const s = engineSchemaFrom({
      args: [{ name: 'a', type: 'int' }, { type: 'int' }],
      env: [{ name: 'X_Y' }],
      allowed_prefixes: ['X_'],
    });
    expect(s.args).toHaveLength(1);
    expect(s.env[0].name).toBe('X_Y');
    expect(s.allowed_prefixes).toEqual(['X_']);
  });
  it('reads roles when the node gives them, and leaves them out otherwise', () => {
    expect(engineSchemaFrom({ args: [], roles: { context: 'context_length' } }).roles).toEqual({
      context: 'context_length',
    });
    expect('roles' in engineSchemaFrom({ args: [] })).toBe(false);
    expect('roles' in engineSchemaFrom({ args: [], roles: { context: 3 } })).toBe(false);
  });
  it('reads a bare list as arguments and nothing as empty', () => {
    expect(engineSchemaFrom([{ name: 'a', type: 'int' }]).args).toHaveLength(1);
    expect(engineSchemaFrom(null)).toEqual({ args: [], env: [], allowed_prefixes: [] });
  });
});

describe('argKind', () => {
  it.each([
    ['int', 'int'],
    ['Optional[int]', 'int'],
    ['float', 'float'],
    ['int | float', 'float'],
    ['bool', 'bool'],
    ['str', 'string'],
    ['list[str]', 'other'],
    ['int | str', 'other'],
    ['', 'other'],
  ])('%s is %s', (t, k) => expect(argKind(t)).toBe(k));
});

describe('searchEntries', () => {
  it('ranks prefix, then contains, then help; empty query gives all', () => {
    const names = (q: string) => searchEntries(schema.args, q).map((a) => a.name);
    expect(names('')).toHaveLength(4);
    expect(names('beta')).toEqual(['beta_ratio']);
    expect(names('_')).toHaveLength(4);
    expect(names('share')).toEqual(['beta_ratio']);
    expect(names('zzz')).toEqual([]);
    expect(searchEntries(schema.args, '', 2)).toHaveLength(2);
  });
});

describe('parseArgInput / validateArgs', () => {
  const arg = (n: string) => schema.args.find((a) => a.name === n);
  it('types the text by the schema', () => {
    expect(parseArgInput(arg('alpha_limit'), '8')).toEqual({ ok: true, value: 8 });
    expect(parseArgInput(arg('alpha_limit'), '8.5')).toEqual({ ok: false, error: 'Whole number' });
    expect(parseArgInput(arg('beta_ratio'), '0.25')).toEqual({ ok: true, value: 0.25 });
    expect(parseArgInput(arg('delta_flag'), 'true')).toEqual({ ok: true, value: true });
    expect(parseArgInput(arg('delta_flag'), 'yes').ok).toBe(false);
    expect(parseArgInput(arg('gamma_mode'), 'slow')).toEqual({ ok: false, error: 'One of auto, fast' });
    expect(parseArgInput(arg('gamma_mode'), 'fast')).toEqual({ ok: true, value: 'fast' });
    expect(parseArgInput(arg('gamma_mode'), ' ')).toEqual({ ok: false, error: 'Enter a value' });
  });
  it('reads unknown arguments as JSON, else text', () => {
    expect(parseArgInput(undefined, '[1,2]')).toEqual({ ok: true, value: [1, 2] });
    expect(parseArgInput(undefined, 'abc')).toEqual({ ok: true, value: 'abc' });
  });
  it('flags unknown names and wrong types in the engine block, naming the path', () => {
    const issues = validateArgs(
      { inference: { fw: { alpha_limit: 'x', beta_rato: 1, 'delta-flag': true, gamma_mode: 'fast' } } },
      'fw',
      schema,
    );
    expect(issues.map((i) => i.path)).toEqual(['inference.fw.alpha_limit', 'inference.fw.beta_rato']);
    expect(issues[0].message).toContain('Whole number');
    expect(issues[1].message).toContain('Did you mean beta_ratio?');
  });
  it('checks nothing without a schema or a framework', () => {
    const o = { inference: { fw: { nope: 1 } } };
    expect(validateArgs(o, 'fw', { args: [], env: [], allowed_prefixes: [] })).toEqual([]);
    expect(validateArgs(o, undefined, schema)).toEqual([]);
  });
  it('accepts an unset (null) value', () => {
    expect(validateArgs({ inference: { fw: { alpha_limit: null } } }, 'fw', schema)).toEqual([]);
  });
});

describe('withArg', () => {
  it('sets the argument in the framework block, keeping the rest', () => {
    const t = withArg('{"maxConcurrency": 2}', 'fw', 'alpha_limit', 8) as string;
    expect(JSON.parse(t)).toEqual({ maxConcurrency: 2, inference: { fw: { alpha_limit: 8 } } });
  });
  it('starts from empty and refuses text that is not an object', () => {
    expect(JSON.parse(withArg('', 'fw', 'a', true) as string)).toEqual({ inference: { fw: { a: true } } });
    expect(withArg('{oops', 'fw', 'a', 1)).toBeNull();
    expect(withArg('[1]', 'fw', 'a', 1)).toBeNull();
  });
});

describe('environment rows', () => {
  it('validates names against the allowed prefixes', () => {
    const p = schema.allowed_prefixes;
    expect(validateEnvName('FOO_X', p)).toBe('');
    expect(validateEnvName('HOME', p)).toBe('Only FOO_, BAR_ are allowed on this node');
    expect(validateEnvName('FOO X', p)).toBe('Letters, digits and underscores only');
    expect(validateEnvName('', p)).toBe('Enter a name');
    expect(validateEnvName('ANY_THING', [])).toBe('');
  });
  it('reports each row once: bad name, duplicate, empty value; blank rows are ignored', () => {
    const rows = [
      { id: 1, name: 'FOO_A', value: '1' },
      { id: 2, name: 'FOO_A', value: '2' },
      { id: 3, name: 'HOME', value: 'x' },
      { id: 4, name: 'BAR_B', value: '' },
      { id: 5, name: '', value: '' },
      { id: 6, name: '', value: 'orphan' },
    ];
    expect(validateEnvRows(rows, schema.allowed_prefixes)).toEqual({
      2: 'Already set in another row',
      3: 'Only FOO_, BAR_ are allowed on this node',
      4: 'Enter a value',
      6: 'Enter a name',
    });
  });
  it('builds the env map, round-trips the overrides and marks changed rows', () => {
    const rows = envRowsFrom({ FOO_A: '1', FOO_B: '2' });
    expect(envFromRows([...rows, { id: 9, name: '', value: '' }])).toEqual({ FOO_A: '1', FOO_B: '2' });
    const o = buildOverrides({}, { engine: 'x' }, [], { FOO_A: '1' });
    expect(o).toEqual({ engine: 'x', inference: { env: { FOO_A: '1' } } });
    expect(envOf(o)).toEqual({ FOO_A: '1' });
    expect(extraFromOverrides(o)).toEqual({ engine: 'x' });
    const running = { FOO_A: '1' };
    expect(envRowChanged({ id: 1, name: 'FOO_A', value: '1' }, running)).toBe(false);
    expect(envRowChanged({ id: 1, name: 'FOO_A', value: '2' }, running)).toBe(true);
    expect(envRowChanged({ id: 1, name: 'FOO_N', value: '2' }, running)).toBe(true);
    expect(envRowChanged({ id: 1, name: '', value: '' }, running)).toBe(false);
  });
  it('lists env changes as old to new in the diff, labelled', () => {
    const d = diffOverrides({ inference: { env: { FOO_A: '1' } } }, { inference: { env: { FOO_A: '2', FOO_B: '3' } } });
    expect(d.map((c) => [c.label, c.from, c.to])).toEqual([
      ['Environment FOO_A', '1', '2'],
      ['Environment FOO_B', undefined, '3'],
    ]);
  });
  it('keeps env out of the Advanced JSON', () => {
    const r = parseAdvanced('{"inference": {"env": {"FOO_A": "1"}}}');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('Engine environment editor');
  });
});

describe('keyAtCursor / insertKey', () => {
  const text = '{\n  "inference": {\n    "fw": { "alp": 1, "beta_ratio": 0.5 }\n  }\n}';
  it('finds the key under the cursor, whole and up to the cursor', () => {
    const pos = text.indexOf('alp') + 3;
    const k = keyAtCursor(text, pos);
    expect(k).toMatchObject({ prefix: 'alp', word: 'alp', closed: true });
    const mid = keyAtCursor(text, text.indexOf('beta_ratio') + 4);
    expect(mid).toMatchObject({ prefix: 'beta', word: 'beta_ratio' });
  });
  it('is null in a value, outside strings and right after a closing quote', () => {
    expect(keyAtCursor(text, text.indexOf('0.5'))).toBeNull();
    expect(keyAtCursor(text, 0)).toBeNull();
    expect(keyAtCursor(text, text.indexOf('alp') + 4)).toBeNull();
    expect(keyAtCursor('{"a": "val', 10)).toBeNull();
  });
  it('replaces the key, adding the closing quote when it is missing', () => {
    const k = keyAtCursor(text, text.indexOf('alp') + 3)!;
    const r = insertKey(text, k, 'alpha_limit');
    expect(r.text).toContain('"alpha_limit": 1');
    expect(r.cursor).toBe(text.indexOf('alp') + 'alpha_limit'.length + 1);
    const open = '{"al';
    const o = insertKey(open, keyAtCursor(open, 4)!, 'alpha_limit');
    expect(o.text).toBe('{"alpha_limit"');
  });
});

describe('engineArgRows / resolvedText', () => {
  it('marks what we set and what differs from the schema default, sorted by name', () => {
    const rows = engineArgRows({
      resolved: { gamma_mode: 'fast', alpha_limit: 4, beta_ratio: 0.9, delta_flag: false, extra: null },
      config: { alpha_limit: 4 },
      overrides: { inference: { fw: { 'gamma-mode': 'fast' } } },
      framework: 'fw',
      schema,
    });
    expect(rows.map((r) => [r.name, r.marker])).toEqual([
      ['alpha_limit', 'set'],
      ['beta_ratio', 'non-default'],
      ['delta_flag', null],
      ['extra', null],
      ['gamma_mode', 'set'],
    ]);
    expect(rows.find((r) => r.name === 'extra')?.value).toBe('null');
  });
  it('falls back to the config handed to the engine; empty when neither is reported', () => {
    expect(engineArgRows({ config: { a: 1 } }).map((r) => r.name)).toEqual(['a']);
    expect(engineArgRows({})).toEqual([]);
  });
  it('shows an object value as JSON', () => {
    expect(engineArgRows({ resolved: { o: { x: 1 } } })[0].value).toBe('{"x":1}');
  });
  it('resolves a field text from the engine report only when it has a value', () => {
    expect(resolvedText({ a: 5, b: null, c: 'x' }, 'a')).toBe('5');
    expect(resolvedText({ b: null }, 'b')).toBeUndefined();
    expect(resolvedText(undefined, 'a')).toBeUndefined();
  });
});

describe('reserved environment variables', () => {
  const env = [
    { name: 'CUDA_VISIBLE_DEVICES', reserved: true, allowed: false },
    { name: 'FOO_LEVEL', allowed: true },
    { name: 'FOO_OFF', allowed: false },
    { name: 'FOO_OWNED', allowed: true, reserved: true },
    { name: 'FOO_TWO' },
  ];
  it('examples are allowed and not reserved, in schema order', () => {
    expect(envExamples(env, 3).map((e) => e.name)).toEqual(['FOO_LEVEL', 'FOO_TWO']);
    expect(envExamples(env, 1).map((e) => e.name)).toEqual(['FOO_LEVEL']);
  });
  it('refuses a reserved name inline', () => {
    const reserved = reservedNames(env);
    expect(validateEnvName('FOO_OWNED', ['FOO_'], reserved)).toBe('FOO_OWNED is set by the runtime');
    expect(validateEnvName('FOO_LEVEL', ['FOO_'], reserved)).toBe('');
    expect(validateEnvRows([{ id: 1, name: 'FOO_OWNED', value: '1' }], ['FOO_'], reserved)).toEqual({
      1: 'FOO_OWNED is set by the runtime',
    });
  });
});

describe('resolvedValue', () => {
  it('says whether the value is in the engine config (model) or only resolved (engine)', () => {
    const resolved = { a: 5, b: 7 };
    expect(resolvedValue(resolved, { a: 5 }, 'a')).toEqual({ text: '5', from: 'model' });
    expect(resolvedValue(resolved, { a: 5 }, 'b')).toEqual({ text: '7', from: 'engine' });
    expect(resolvedValue(resolved, undefined, 'a')).toEqual({ text: '5', from: 'engine' });
    expect(resolvedValue(resolved, {}, 'zz')).toBeUndefined();
  });
});
