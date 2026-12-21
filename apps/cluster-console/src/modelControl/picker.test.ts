import { describe, expect, it } from 'vitest';

import type { NodeView } from '~/api/types';
import { availabilityOn, collectModels, filterModels, parseModelRef, pickerOptions } from './picker';

const m = (name: string, version: string, status: string, bucket = '1338') => ({
  name,
  version,
  bucket,
  status,
  ceiling: null,
  in_flight: null,
  queue: null,
});
const node = (id: string, models: ReturnType<typeof m>[]): NodeView =>
  ({ id, inference: { devices: [], models } }) as unknown as NodeView;

const nodes = [
  node('a', [m('glm-5.3', 'v1', 'ready'), m('qwen3-8b', 'v1', 'pending'), m('bge-m3', 'v1', 'pending')]),
  node('b', [m('qwen3-8b', 'v1', 'ready'), m('qwen3-8b', 'v2', 'pending'), m('glm-5.3', 'v1', 'pending')]),
  { id: 'c', inference: null } as unknown as NodeView,
];

describe('collectModels', () => {
  const all = collectModels(nodes);
  it('is the union across nodes, once each', () => {
    expect(all.map((x) => x.key)).toEqual([
      '1338/bge-m3/v1',
      '1338/glm-5.3/v1',
      '1338/qwen3-8b/v2',
      '1338/qwen3-8b/v1',
    ]);
  });
  it('remembers where each is and in what state', () => {
    expect(all.find((x) => x.key === '1338/qwen3-8b/v1')?.on).toEqual([
      { node: 'a', status: 'pending' },
      { node: 'b', status: 'ready' },
    ]);
  });
  it('copes with no nodes', () => {
    expect(collectModels([])).toEqual([]);
  });
});

describe('filterModels', () => {
  const all = collectModels(nodes);
  it('matches every word in any part', () => {
    expect(filterModels(all, 'qwen v2').map((x) => x.key)).toEqual(['1338/qwen3-8b/v2']);
    expect(filterModels(all, 'GLM').length).toBe(1);
    expect(filterModels(all, '1338/bge').length).toBe(1);
  });
  it('returns all for a blank query and none for no match', () => {
    expect(filterModels(all, '  ')).toHaveLength(4);
    expect(filterModels(all, 'zzz')).toEqual([]);
  });
});

describe('parseModelRef', () => {
  it('reads bucket/name/version', () => {
    expect(parseModelRef(' 1338/glm-5.3/v2 ')).toEqual({ bucket: '1338', name: 'glm-5.3', version: 'v2' });
  });
  it.each(['glm', '1338/glm', '0/a/b', 'x/a/b', '1338/a b/v1', '1338/a/b/c', '1338/-a/v1'])('refuses %s', (s) => {
    expect(parseModelRef(s)).toBeNull();
  });
});

describe('availabilityOn', () => {
  const all = collectModels(nodes);
  const get = (k: string) => all.find((x) => x.key === k) ?? null;
  it('lets a pending model load, and a model the node does not report', () => {
    expect(availabilityOn(get('1338/qwen3-8b/v1'), 'a').loadable).toBe(true);
    expect(availabilityOn(get('1338/bge-m3/v1'), 'b').loadable).toBe(true);
    expect(availabilityOn(null, 'a').loadable).toBe(true);
  });
  it('refuses one the node holds, with the reason', () => {
    const r = availabilityOn(get('1338/qwen3-8b/v1'), 'b');
    expect(r.loadable).toBe(false);
    expect(r.reason).toMatch(/Already ready/);
  });
  it('lets an errored attempt be retried', () => {
    const e = collectModels([node('a', [m('x', 'v1', 'error')])])[0];
    expect(availabilityOn(e, 'a').loadable).toBe(true);
  });
});

describe('pickerOptions', () => {
  const all = collectModels(nodes);
  it('adds a typed ref nobody reports', () => {
    const o = pickerOptions(all, '1338/new-model/v1');
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ typed: true, key: '1338/new-model/v1' });
  });
  it('does not duplicate a reported one', () => {
    expect(pickerOptions(all, '1338/glm-5.3/v1').filter((x) => x.typed)).toEqual([]);
  });
});
