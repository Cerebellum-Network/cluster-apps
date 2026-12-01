import { describe, expect, it } from 'vitest';

import type { NodeView } from '~/api/types';

import { capacityByCard, cardLabel, cardsLine, gpuIds, poolCapacity, poolGrid, poolHosts } from './gpuPool';

const gpu = (device_id: string | undefined, model = 'NVIDIA H100 80GB HBM3') => ({
  ...(device_id === undefined ? {} : { device_id }),
  model,
  vram_total_bytes: 85_000_000_000,
  vram_used_bytes: 0,
});
const model = (name: string, device_ids: string[] | null | undefined, status = 'ready') => ({
  name,
  version: 'v1',
  bucket: '1',
  status,
  ceiling: null,
  in_flight: null,
  queue: null,
  ...(device_ids === undefined ? {} : { device_ids }),
});
const node = (id: string, inference: NonNullable<NodeView['inference']> | null): NodeView => ({
  id,
  host: id,
  healthy: true,
  last_seen: '2026-12-01T00:00:00Z',
  modules: [],
  runtimes: [],
  sandbox: null,
  inference,
  agent: null,
  chain: null,
});

const a = node('a', {
  provider: 'zb',
  devices: [gpu('0'), gpu('1'), gpu('2'), gpu('3')],
  models: [model('glm', ['0', '1']), model('small', ['2']), model('gone', ['3'], 'error')],
});
const b = node('b', {
  provider: 'lambda',
  devices: [gpu('0', 'NVIDIA RTX PRO 6000 Blackwell Server Edition')],
  models: [],
});

describe('cardLabel', () => {
  it('shortens vendor names', () => {
    expect(cardLabel('NVIDIA H100 80GB HBM3')).toBe('H100 80GB');
    expect(cardLabel('NVIDIA RTX PRO 6000 Blackwell Server Edition')).toBe('RTX PRO 6000');
    expect(cardLabel('NVIDIA A100-SXM4-80GB')).toBe('A100-SXM4-80GB');
  });
  it('is null without a name', () => {
    expect(cardLabel('')).toBeNull();
    expect(cardLabel(undefined)).toBeNull();
  });
});

describe('poolHosts', () => {
  it('skips nodes with no inference module and reads holders per GPU', () => {
    const hosts = poolHosts([node('x', null), a]);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].provider).toBe('zb');
    expect(hosts[0].gpus.map((g) => g.models)).toEqual([['glm'], ['glm'], ['small'], []]);
    expect(hosts[0].known).toBe(true);
  });
  it('is not known when a loaded model does not say where it runs', () => {
    const h = poolHosts([node('old', { devices: [gpu('0')], models: [model('glm', undefined)] })])[0];
    expect(h.known).toBe(false);
    expect(h.gpus[0].models).toBeNull();
  });
  it('is not known when the GPUs have no ids but a model is loaded', () => {
    const h = poolHosts([node('old', { devices: [gpu(undefined)], models: [model('glm', ['0'])] })])[0];
    expect(h.known).toBe(false);
  });
  it('a host with no loaded model has all GPUs free, even without ids', () => {
    const h = poolHosts([node('idle', { devices: [gpu(undefined)], models: [] })])[0];
    expect(h.known).toBe(true);
    expect(h.gpus[0].models).toEqual([]);
  });
});

describe('capacity', () => {
  const hosts = poolHosts([a, b, node('old', { devices: [gpu('0'), gpu('1')], models: [model('glm', null)] })]);
  it('counts holding, free and not known apart', () => {
    expect(poolCapacity(hosts)).toEqual({ holding: 3, free: 2, unknown: 2, total: 7 });
  });
  it('splits per card', () => {
    expect(capacityByCard(hosts)).toEqual([
      { card: 'H100 80GB', holding: 3, free: 1, unknown: 2, total: 6 },
      { card: 'RTX PRO 6000', holding: 0, free: 1, unknown: 0, total: 1 },
    ]);
  });
  it('counts a GPU shared by two models once', () => {
    const shared = poolHosts([node('s', { devices: [gpu('0')], models: [model('x', ['0']), model('y', ['0'])] })]);
    expect(poolCapacity(shared)).toEqual({ holding: 1, free: 0, unknown: 0, total: 1 });
  });
});

describe('poolGrid', () => {
  it('lists models down and hosts across, with free GPUs', () => {
    const hosts = poolHosts([a, b]);
    const grid = poolGrid(hosts);
    expect(grid.models.map((m) => m.name)).toEqual(['glm', 'small']);
    expect(grid.models[0].cells).toEqual([['0', '1'], []]);
    expect(grid.free).toEqual([['3'], ['0']]);
  });
  it('leaves a host that does not say null, not empty', () => {
    const hosts = poolHosts([a, node('old', { devices: [gpu('0')], models: [model('glm', undefined)] })]);
    const grid = poolGrid(hosts);
    expect(grid.models[0].cells[1]).toBeNull();
    expect(grid.free[1]).toBeNull();
  });
});

describe('the wire shape', () => {
  // The console backend sends device_id "" when the runtime gives none, and device_ids null when a model has no allocation.
  it('an empty device_ids on a loaded model is not known', () => {
    const h = poolHosts([node('w', { devices: [gpu('0'), gpu('1')], models: [model('glm', [])] })])[0];
    expect(h.known).toBe(false);
    expect(poolCapacity([h])).toEqual({ holding: 0, free: 0, unknown: 2, total: 2 });
  });
  it('an idle host with empty device ids numbers its GPUs by position', () => {
    const h = poolHosts([node('idle', { devices: [gpu(''), gpu('')], models: [] })])[0];
    expect(h.gpus.map((g) => g.id)).toEqual(['0', '1']);
    expect(poolGrid([h]).free).toEqual([['0', '1']]);
  });
  it('a loaded model on a host with empty device ids is not known', () => {
    const h = poolHosts([node('w', { devices: [gpu('')], models: [model('glm', ['0'])] })])[0];
    expect(h.known).toBe(false);
  });
});

describe('unhealthy hosts', () => {
  it('are not counted as free', () => {
    const sick = { ...node('sick', { devices: [gpu('0'), gpu('1')], models: [] }), healthy: false };
    const hosts = poolHosts([sick]);
    expect(poolCapacity(hosts)).toEqual({ holding: 0, free: 0, unknown: 2, total: 2 });
    expect(poolGrid(hosts).free).toEqual([null]);
  });
});

describe('a host with no GPU', () => {
  const remote = node('zai', { devices: [], models: [model('glm-flash', [])] });
  it('is known and has nothing to hold or free', () => {
    const hosts = poolHosts([a, remote]);
    expect(hosts[1].known).toBe(true);
    const grid = poolGrid(hosts);
    expect(grid.free[1]).toEqual([]);
    expect(grid.models.map((m) => m.name)).toContain('glm-flash');
    expect(grid.models.find((m) => m.name === 'glm-flash')?.cells).toEqual([[], []]);
  });
});

describe('grid rows', () => {
  it('keep the same name in two buckets apart', () => {
    const one = { ...model('glm', ['0']), bucket: '1' };
    const two = { ...model('glm', ['1']), bucket: '2' };
    const grid = poolGrid(poolHosts([node('x', { devices: [gpu('0'), gpu('1')], models: [one, two] })]));
    expect(grid.models.map((m) => [m.bucket, m.cells[0], m.ambiguous])).toEqual([
      ['1', ['0'], true],
      ['2', ['1'], true],
    ]);
  });
  it('show a model of a host that does not say which GPUs as not reported', () => {
    const grid = poolGrid(poolHosts([a, node('old', { devices: [gpu('0')], models: [model('other', undefined)] })]));
    expect(grid.models.find((m) => m.name === 'other')?.cells).toEqual([[], null]);
    expect(grid.models.find((m) => m.name === 'glm')?.cells[1]).toEqual([]);
  });
  it('do not count a pending model as holding a GPU', () => {
    const h = poolHosts([node('p', { devices: [gpu('0')], models: [model('glm', ['0'], 'pending')] })]);
    expect(poolCapacity(h)).toEqual({ holding: 0, free: 1, unknown: 0, total: 1 });
  });
});

describe('gpuIds and cardsLine', () => {
  it('compresses runs of three or more', () => {
    expect(gpuIds(['0', '1', '2', '3', '5'])).toBe('0–3, 5');
    expect(gpuIds(['0', '1'])).toBe('0, 1');
    expect(gpuIds(['b', 'a'])).toBe('b, a');
  });
  it('counts cards per host', () => {
    expect(cardsLine(poolHosts([a])[0])).toBe('4 × H100 80GB');
    expect(cardsLine({ gpus: [] })).toBe('');
  });
});
