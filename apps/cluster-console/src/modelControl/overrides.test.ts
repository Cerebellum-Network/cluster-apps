import { describe, expect, it } from 'vitest';

import {
  buildOverrides,
  FIELDS,
  deletePath,
  diffOverrides,
  extraFromOverrides,
  fieldsFromOverrides,
  formatDevices,
  engineChoice,
  withoutEngineEnv,
  engineFields,
  parseAdvanced,
  planReload,
  runningValues,
  showValue,
  sameDevices,
  validateFields,
  withoutEngineBlocks,
} from './overrides';

const schemaOf = (roles: Record<string, string> | undefined, args: object[] = []) => ({ roles, args }) as never;
const VLLM = engineFields(
  'vllm',
  schemaOf({
    context: 'max_model_len',
    memory: 'gpu_memory_utilization',
    concurrency: 'max_num_seqs',
    kv_cache_dtype: 'kv_cache_dtype',
    eager: 'enforce_eager',
  }),
);
const DEFS = [...FIELDS, ...VLLM];

const running = {
  maxConcurrency: 32,
  inference: { instances: 1, vllm: { max_model_len: 131072, enable_chunked_prefill: true } },
};

describe('fields and advanced', () => {
  it('splits overrides into field texts and the remainder', () => {
    expect(fieldsFromOverrides(running, DEFS)).toMatchObject({
      maxConcurrency: '32',
      instances: '1',
      context: '131072',
    });
    expect(extraFromOverrides(running, DEFS)).toEqual({ inference: { vllm: { enable_chunked_prefill: true } } });
    expect(extraFromOverrides(null)).toEqual({});
  });

  it('round-trips: fields plus remainder rebuild the overrides', () => {
    expect(buildOverrides(fieldsFromOverrides(running, DEFS), extraFromOverrides(running, DEFS), DEFS)).toEqual(
      running,
    );
  });

  it('omits empty fields and types the rest', () => {
    const v = {
      ...fieldsFromOverrides(null, DEFS),
      concurrency: '64',
      eager: 'false',
      memory: '0.9',
    };
    expect(buildOverrides(v, {}, DEFS)).toEqual({
      inference: { vllm: { max_num_seqs: 64, enforce_eager: false, gpu_memory_utilization: 0.9 } },
    });
    expect(buildOverrides(fieldsFromOverrides(null, DEFS), {}, DEFS)).toEqual({});
  });

  it('deletePath prunes the blocks it empties', () => {
    expect(deletePath({ inference: { vllm: { a: 1 } } }, ['inference', 'vllm', 'a'])).toEqual({});
  });
});

describe('validation', () => {
  it('accepts empty and valid values', () => {
    expect(validateFields({ ...fieldsFromOverrides(null, DEFS), concurrency: '64', memory: '0.9' }, DEFS)).toEqual({});
  });

  it('names what is wrong per field', () => {
    const defs = [
      ...FIELDS,
      ...engineFields(
        'vllm',
        schemaOf({ context: 'a', memory: 'b', concurrency: 'c', kv_cache_dtype: 'd', eager: 'e' }, [
          { name: 'd', choices: ['auto', 'fp8'] },
        ]),
      ),
    ];
    const e = validateFields(
      {
        ...fieldsFromOverrides(null, defs),
        concurrency: '0',
        context: '12k',
        memory: '1.5',
        kv_cache_dtype: 'fp4',
        eager: 'maybe',
      },
      defs,
    );
    expect(Object.keys(e).sort()).toEqual(['concurrency', 'context', 'eager', 'kv_cache_dtype', 'memory']);
  });

  it('refuses a GPU memory share of 0', () => {
    expect(validateFields({ ...fieldsFromOverrides(null, DEFS), memory: '0' }, DEFS)).toHaveProperty('memory');
  });
});

describe('parseAdvanced', () => {
  it('treats blank as none', () => {
    expect(parseAdvanced('  ')).toEqual({ ok: true, value: {} });
  });

  it('accepts the vllm block when the framework is not known', () => {
    expect(parseAdvanced('{"inference":{"vllm":{"enable_chunked_prefill":true}}}').ok).toBe(true);
  });

  it('refuses another engine when the framework is not known', () => {
    const r = parseAdvanced('{"inference":{"sglang":{"enable_mixed_chunk":true}}}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/"inference.sglang" is not accepted.*"inference.vllm"/);
  });

  it('accepts only the model\u2019s own framework when it is known', () => {
    const sg = '{"inference":{"sglang":{"enable_mixed_chunk":true}}}';
    expect(parseAdvanced(sg, FIELDS, 'sglang').ok).toBe(true);
    const r = parseAdvanced('{"inference":{"vllm":{"max_num_seqs":8}}}', FIELDS, 'sglang');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/runs sglang/);
  });

  it.each([
    ['{', /Not valid JSON/],
    ['[1]', /JSON object/],
    ['{"vllm":{}}', /inside a stage/],
    ['{"bogus":1}', /Unknown key "bogus"/],
    ['{"inference":{"nope":1}}', /"inference.nope" is not accepted/],
    ['{"inference":{"vllm":1}}', /must be an object of vllm arguments/],
    ['{"inference":{"vllm":{"model":"/x"}}}', /not overridable/],
    ['{"maxConcurrency":"8"}', /must be a number/],
  ])('refuses %s', (text, why) => {
    const r = parseAdvanced(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(why);
  });

  it('refuses a key a field owns', () => {
    const r = parseAdvanced('{"inference":{"vllm":{"max_num_seqs":8}}}', DEFS);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Sequences at once/);
  });
});

describe('engine rows from the schema roles', () => {
  const SGLANG = schemaOf(
    {
      context: 'context_length',
      memory: 'mem_fraction_static',
      concurrency: 'max_running_requests',
      kv_cache_dtype: 'kv_cache_dtype',
      eager: 'disable_cuda_graph',
    },
    [
      { name: 'kv_cache_dtype', choices: ['auto', 'fp8_e5m2'], default: 'auto', help: 'Data type for KV cache' },
      { name: 'mem_fraction_static', default: 0.88 },
    ],
  );

  it('writes the engine\u2019s own argument under inference.<framework>', () => {
    const rows = engineFields('sglang', SGLANG);
    expect(rows.map((r) => r.path.join('.'))).toEqual([
      'inference.sglang.context_length',
      'inference.sglang.mem_fraction_static',
      'inference.sglang.max_running_requests',
      'inference.sglang.kv_cache_dtype',
      'inference.sglang.disable_cuda_graph',
    ]);
    expect(rows.map((r) => r.key)).toEqual([
      'context_length',
      'mem_fraction_static',
      'max_running_requests',
      'kv_cache_dtype',
      'disable_cuda_graph',
    ]);
    const defs = [...FIELDS, ...rows];
    const built = buildOverrides({ ...fieldsFromOverrides(null, defs), context: '8192', eager: 'true' }, {}, defs);
    expect(built).toEqual({ inference: { sglang: { context_length: 8192, disable_cuda_graph: true } } });
  });

  it('takes choices, default and help from the schema argument', () => {
    const kv = engineFields('sglang', SGLANG).find((r) => r.id === 'kv_cache_dtype');
    expect(kv).toMatchObject({
      kind: 'enum',
      options: ['auto', 'fp8_e5m2'],
      placeholder: 'auto',
      hint: 'Data type for KV cache',
    });
    expect(engineFields('sglang', SGLANG).find((r) => r.id === 'memory')?.placeholder).toBe('0.88');
  });

  it('skips a role the schema does not name', () => {
    const rows = engineFields('sglang', schemaOf({ context: 'context_length' }));
    expect(rows.map((r) => r.id)).toEqual(['context']);
  });

  it('shows no engine rows without a framework or roles', () => {
    expect(engineFields(undefined, SGLANG)).toEqual([]);
    expect(engineFields('sglang', schemaOf(undefined))).toEqual([]);
    expect(engineFields('sglang', undefined)).toEqual([]);
    expect(engineFields('sglang', schemaOf({}))).toEqual([]);
  });
});

describe('diff and plan', () => {
  it('lists changed leaves with labels, added and removed', () => {
    const next = {
      maxConcurrency: 64,
      inference: { instances: 1, vllm: { max_model_len: 131072, kv_cache_dtype: 'fp8' } },
    };
    expect(diffOverrides(running, next, {}, DEFS)).toEqual([
      {
        path: 'inference.vllm.enable_chunked_prefill',
        label: 'inference.vllm.enable_chunked_prefill',
        from: true,
        to: undefined,
      },
      { path: 'inference.vllm.kv_cache_dtype', label: 'KV-cache type', from: undefined, to: 'fp8' },
      { path: 'maxConcurrency', label: 'Capacity at once', from: 32, to: 64 },
    ]);
  });

  it('finds nothing when equal, even with another key order', () => {
    expect(diffOverrides({ a: 1, b: 2 } as never, { b: 2, a: 1 } as never)).toEqual([]);
  });

  it('sends only what changed', () => {
    const p = planReload({
      currentDevices: ['0', '1'],
      currentOverrides: running,
      devices: ['0', '1'],
      overrides: { ...running, maxConcurrency: 64 },
    });
    expect(p.body).toEqual({ overrides: { ...running, maxConcurrency: 64 } });
    expect(p.gpuChange).toBeNull();
    const g = planReload({
      currentDevices: ['0', '1'],
      currentOverrides: running,
      devices: ['3', '1', '0'],
      overrides: running,
    });
    expect(g.body).toEqual({ device_ids: [0, 1, 3] });
    expect(g.gpuChange).toEqual({ from: ['0', '1'], to: ['3', '1', '0'] });
  });

  it('is empty when nothing differs, and leaves unreported overrides alone', () => {
    expect(
      planReload({ currentDevices: ['0'], currentOverrides: running, devices: ['0'], overrides: running }).empty,
    ).toBe(true);
    const unknown = planReload({ currentDevices: ['0'], currentOverrides: null, devices: ['0'], overrides: {} });
    expect(unknown.empty).toBe(true);
    expect(unknown.body).toEqual({});
  });

  it('clears overrides with {} when the user removed everything', () => {
    const p = planReload({
      currentDevices: ['0'],
      currentOverrides: { maxConcurrency: 8 },
      devices: ['0'],
      overrides: {},
    });
    expect(p.body).toEqual({ overrides: {} });
  });
});

describe('devices', () => {
  it('formats runs', () => {
    expect(formatDevices(['0', '1', '2', '3'])).toBe('0–3');
    expect(formatDevices(['5', '0', '2', '1'])).toBe('0–2, 5');
    expect(formatDevices(['0', '1'])).toBe('0, 1');
    expect(formatDevices([])).toBe('none');
    expect(formatDevices(null)).toBe('none');
  });
  it('compares as sets', () => {
    expect(sameDevices(['1', '0'], ['0', '1'])).toBe(true);
    expect(sameDevices(['0'], ['0', '1'])).toBe(false);
    expect(sameDevices(null, [])).toBe(true);
  });
});

describe('the running value as a diff "from"', () => {
  const next = { inference: { vllm: { max_model_len: 8192 } } };
  it('is the reported max_model_len when no override is set', () => {
    const effective = runningValues({ max_model_len: 4096 }, DEFS);
    const [c] = diffOverrides({}, next, effective, DEFS);
    expect(`${showValue(c.from)} → ${showValue(c.to)}`).toBe('4096 → 8192');
    expect(
      planReload({
        currentDevices: ['0'],
        currentOverrides: {},
        devices: ['0'],
        overrides: next,
        effective,
        defs: DEFS,
      }).changes[0].from,
    ).toBe(4096);
  });
  it('is the override when one is set, and default when nothing is known', () => {
    const effective = runningValues({ max_model_len: 4096 }, DEFS);
    expect(diffOverrides({ inference: { vllm: { max_model_len: 2048 } } }, next, effective, DEFS)[0].from).toBe(2048);
    expect(showValue(diffOverrides({}, next, runningValues({ max_model_len: null }, DEFS), DEFS)[0].from)).toBe(
      'default',
    );
  });
});

describe('choosing the engine', () => {
  const both = { engine: { framework: 'vllm' }, available_engines: ['sglang', 'vllm'] };

  it('follows the running engine until another is picked', () => {
    expect(engineChoice(both, null)).toMatchObject({
      framework: 'vllm',
      running: 'vllm',
      switching: false,
      show: true,
    });
    expect(engineChoice(both, 'sglang')).toMatchObject({ framework: 'sglang', running: 'vllm', switching: true });
    expect(engineChoice(both, 'vllm')).toMatchObject({ framework: 'vllm', switching: false });
  });

  it('shows the selector only when the package carries more than one engine', () => {
    expect(engineChoice({ engine: { framework: 'vllm' }, available_engines: ['vllm'] }, null).show).toBe(false);
    expect(engineChoice({ engine: { framework: 'vllm' } }, null).show).toBe(false);
    expect(engineChoice({ engine: { framework: 'vllm' }, available_engines: [] }, null).show).toBe(false);
  });

  it('takes the running engine from the model when the engine has not reported', () => {
    expect(engineChoice({ framework: 'sglang', available_engines: ['sglang', 'vllm'] }, null).framework).toBe('sglang');
  });

  it('accepts the picked engine\u2019s block in the Advanced JSON, and no other', () => {
    const sg = '{"inference":{"sglang":{"enable_mixed_chunk":true}}}';
    const vl = '{"inference":{"vllm":{"enable_chunked_prefill":true}}}';
    const picked = engineChoice(both, 'sglang').framework;
    expect(parseAdvanced(sg, FIELDS, picked).ok).toBe(true);
    const r = parseAdvanced(vl, FIELDS, picked);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/runs sglang/);
  });

  it('leaves the framework to the selector', () => {
    const r = parseAdvanced('{"framework":"sglang"}', FIELDS, 'sglang');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Engine selector/);
    expect(extraFromOverrides({ framework: 'sglang', inference: { sglang: { enable_mixed_chunk: true } } })).toEqual({
      inference: { sglang: { enable_mixed_chunk: true } },
    });
  });

  it('stores the pick as overrides.framework, and nothing for the package\u2019s own', () => {
    expect(buildOverrides({}, {}, FIELDS, {}, 'sglang')).toEqual({ framework: 'sglang' });
    expect(buildOverrides({}, {}, FIELDS, {}, null)).toEqual({});
    expect(buildOverrides({}, {}, FIELDS, {})).toEqual({});
  });

  it('drops the other engine\u2019s blocks and keeps the rest', () => {
    const e = {
      inference: { vllm: { a: 1 }, sglang: { b: 2 }, instances: 2 },
      postprocess: { vllm: { c: 3 } },
      maxConcurrency: 4,
    };
    expect(withoutEngineBlocks(e, ['sglang', 'vllm'])).toEqual({ inference: { instances: 2 }, maxConcurrency: 4 });
    expect(e.inference.vllm).toEqual({ a: 1 });
  });

  it('plans a switch as the engine changing and the old engine\u2019s settings going', () => {
    const current = { inference: { vllm: { max_model_len: 4096 } } };
    const next = buildOverrides({}, {}, FIELDS, {}, 'sglang');
    const plan = planReload({ currentDevices: ['0'], currentOverrides: current, devices: ['0'], overrides: next });
    expect(plan.empty).toBe(false);
    expect(plan.body.overrides).toEqual({ framework: 'sglang' });
    expect(plan.changes).toEqual([
      { path: 'framework', label: 'Engine', from: undefined, to: 'sglang' },
      { path: 'inference.vllm.max_model_len', label: 'inference.vllm.max_model_len', from: 4096, to: undefined },
    ]);
  });

  it('plans nothing when the running engine is picked again', () => {
    const current = { framework: 'sglang', inference: { sglang: { mem_fraction_static: 0.8 } } };
    const choice = engineChoice({ engine: { framework: 'sglang' }, available_engines: ['sglang', 'vllm'] }, 'sglang');
    const next = buildOverrides(
      {},
      { inference: { sglang: { mem_fraction_static: 0.8 } } },
      FIELDS,
      {},
      current.framework,
    );
    const plan = planReload({ currentDevices: ['0'], currentOverrides: current, devices: ['0'], overrides: next });
    expect(choice.switching).toBe(false);
    expect(plan.empty).toBe(true);
  });
});

describe('environment on an engine switch', () => {
  const env = { VLLM_X: '1', SGLANG_A: '1', SGL_B: '1', NCCL_Y: '2', CUDA_Z: '3' };

  it('drops the previous engine\u2019s variables and keeps the rest', () => {
    expect(withoutEngineEnv(env, 'vllm')).toEqual({ SGLANG_A: '1', SGL_B: '1', NCCL_Y: '2', CUDA_Z: '3' });
    expect(withoutEngineEnv(env, 'sglang')).toEqual({ VLLM_X: '1', NCCL_Y: '2', CUDA_Z: '3' });
  });

  it('keeps everything for an engine it does not know', () => {
    expect(withoutEngineEnv(env, 'other')).toEqual(env);
    expect(withoutEngineEnv(env, undefined)).toEqual(env);
  });
});
