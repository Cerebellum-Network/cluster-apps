import { describe, expect, it } from 'vitest';

import {
  buildOverrides,
  deletePath,
  diffOverrides,
  extraFromOverrides,
  fieldsFromOverrides,
  formatDevices,
  hasVllmBlock,
  isVllm,
  parseAdvanced,
  planReload,
  runningValues,
  showValue,
  sameDevices,
  validateFields,
} from './overrides';

const running = {
  maxConcurrency: 32,
  inference: { instances: 1, vllm: { max_model_len: 131072, enable_chunked_prefill: true } },
};

describe('fields and advanced', () => {
  it('splits overrides into field texts and the remainder', () => {
    expect(fieldsFromOverrides(running)).toMatchObject({
      maxConcurrency: '32',
      instances: '1',
      max_model_len: '131072',
    });
    expect(extraFromOverrides(running)).toEqual({ inference: { vllm: { enable_chunked_prefill: true } } });
    expect(extraFromOverrides(null)).toEqual({});
  });

  it('round-trips: fields plus remainder rebuild the overrides', () => {
    expect(buildOverrides(fieldsFromOverrides(running), extraFromOverrides(running))).toEqual(running);
  });

  it('omits empty fields and types the rest', () => {
    const v = {
      ...fieldsFromOverrides(null),
      max_num_seqs: '64',
      enforce_eager: 'false',
      gpu_memory_utilization: '0.9',
    };
    expect(buildOverrides(v, {})).toEqual({
      inference: { vllm: { max_num_seqs: 64, enforce_eager: false, gpu_memory_utilization: 0.9 } },
    });
    expect(buildOverrides(fieldsFromOverrides(null), {})).toEqual({});
  });

  it('deletePath prunes the blocks it empties', () => {
    expect(deletePath({ inference: { vllm: { a: 1 } } }, ['inference', 'vllm', 'a'])).toEqual({});
  });
});

describe('validation', () => {
  it('accepts empty and valid values', () => {
    expect(validateFields({ ...fieldsFromOverrides(null), max_num_seqs: '64', gpu_memory_utilization: '0.9' })).toEqual(
      {},
    );
  });

  it('names what is wrong per field', () => {
    const e = validateFields({
      ...fieldsFromOverrides(null),
      max_num_seqs: '0',
      max_model_len: '12k',
      gpu_memory_utilization: '1.5',
      kv_cache_dtype: 'fp4',
      enforce_eager: 'maybe',
    });
    expect(Object.keys(e).sort()).toEqual([
      'enforce_eager',
      'gpu_memory_utilization',
      'kv_cache_dtype',
      'max_model_len',
      'max_num_seqs',
    ]);
  });

  it('refuses a GPU memory share of 0', () => {
    expect(validateFields({ ...fieldsFromOverrides(null), gpu_memory_utilization: '0' })).toHaveProperty(
      'gpu_memory_utilization',
    );
  });
});

describe('parseAdvanced', () => {
  it('treats blank as none', () => {
    expect(parseAdvanced('  ')).toEqual({ ok: true, value: {} });
  });

  it('accepts engine arguments inside a stage block', () => {
    const r = parseAdvanced('{"inference":{"vllm":{"enable_chunked_prefill":true}}}');
    expect(r.ok).toBe(true);
  });

  it.each([
    ['{', /Not valid JSON/],
    ['[1]', /JSON object/],
    ['{"vllm":{}}', /inside "inference"/],
    ['{"bogus":1}', /Unknown key "bogus"/],
    ['{"inference":{"nope":1}}', /Unknown key "inference.nope"/],
    ['{"inference":{"vllm":{"model":"/x"}}}', /not overridable/],
    ['{"maxConcurrency":"8"}', /must be a number/],
  ])('refuses %s', (text, why) => {
    const r = parseAdvanced(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(why);
  });

  it('refuses a key a field owns', () => {
    const r = parseAdvanced('{"inference":{"vllm":{"max_num_seqs":8}}}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Sequences at once/);
  });
});

describe('engine detection', () => {
  it('finds a vllm block in any stage', () => {
    expect(hasVllmBlock({ preprocess: { vllm: {} } })).toBe(true);
    expect(hasVllmBlock({ maxConcurrency: 4 })).toBe(false);
    expect(hasVllmBlock(null)).toBe(false);
  });
  it('treats a reported max_model_len as vLLM, nothing as unknown', () => {
    expect(isVllm({}, 8192)).toBe(true);
    expect(isVllm({}, null)).toBe(false);
    expect(isVllm({ inference: { vllm: {} } }, null)).toBe(true);
  });
});

describe('diff and plan', () => {
  it('lists changed leaves with labels, added and removed', () => {
    const next = {
      maxConcurrency: 64,
      inference: { instances: 1, vllm: { max_model_len: 131072, kv_cache_dtype: 'fp8' } },
    };
    expect(diffOverrides(running, next)).toEqual([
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
    const effective = runningValues({ max_model_len: 4096 });
    const [c] = diffOverrides({}, next, effective);
    expect(`${showValue(c.from)} → ${showValue(c.to)}`).toBe('4096 → 8192');
    expect(
      planReload({ currentDevices: ['0'], currentOverrides: {}, devices: ['0'], overrides: next, effective }).changes[0]
        .from,
    ).toBe(4096);
  });
  it('is the override when one is set, and default when nothing is known', () => {
    const effective = runningValues({ max_model_len: 4096 });
    expect(diffOverrides({ inference: { vllm: { max_model_len: 2048 } } }, next, effective)[0].from).toBe(2048);
    expect(showValue(diffOverrides({}, next, runningValues({ max_model_len: null }))[0].from)).toBe('default');
  });
});
