import { describe, expect, it } from 'vitest';

import type { InferenceNodeMetrics } from '~/api/metricsTypes';
import type { ModelOnNode, NodeView } from '~/api/types';

import {
  gpuUse,
  instanceBar,
  instanceLine,
  instanceState,
  markStale,
  nodeGroup,
  meanUtilisation,
  modelControls,
  nodeRows,
  nodeUp,
  rowToOpen,
  stateWords,
  vramTotals,
  type GpuRow,
} from './inferenceNodes';
import { isInstance, joinModels, mergeNodes } from './serviceMath';

const dev = (device_id: string, used = 0) => ({
  device_id,
  model: 'NVIDIA H100 80GB HBM3',
  vram_total_bytes: 85_000_000_000,
  vram_used_bytes: used,
});
const mod = (name: string, device_ids: string[] | null, status = 'ready', version = 'v1') => ({
  name,
  version,
  bucket: '1338',
  status,
  ceiling: null,
  in_flight: null,
  queue: null,
  device_ids,
});
const node = (id: string, inference: NonNullable<NodeView['inference']> | null, healthy = true): NodeView => ({
  id,
  host: `${id}-host`,
  healthy,
  last_seen: '2026-12-01T00:00:00Z',
  modules: [],
  runtimes: [],
  sandbox: null,
  inference,
  agent: null,
  chain: null,
});
const metrics = (n: string, utils: (number | null)[], up: boolean | null = true): InferenceNodeMetrics => ({
  node: n,
  version: '1.2.3',
  up,
  last_seen: '2026-12-01T00:01:00Z',
  gpus: utils.map((u, i) => ({
    id: `GPU-uuid-${i}`,
    utilization: u,
    memory_used_bytes: 40_000_000_000,
    memory_total_bytes: 80_000_000_000,
  })),
});

const four = node('a', {
  provider: 'zb',
  devices: [dev('0'), dev('1'), dev('2'), dev('3')],
  models: [mod('glm', ['0', '1']), mod('small', ['2']), mod('gone', ['3'], 'error')],
});
const zai = node('zai', { devices: [], models: [mod('glm-5.3', [])] });

describe('nodeRows', () => {
  it('numbers GPUs by the runtime device id, never 1-based', () => {
    const single = node('s', { devices: [dev('0')], models: [] });
    expect(nodeRows([single], [metrics('s', [0])])[0].gpus.map((g) => g.id)).toEqual(['0']);
    const unnumbered = node('s', { devices: [dev(''), dev('')], models: [] });
    expect(nodeRows([unnumbered], [])[0].gpus.map((g) => g.id)).toEqual(['0', '1']);
  });

  it('joins what each GPU holds, free ones empty, an errored model holding none', () => {
    const r = nodeRows([four], [])[0];
    expect(r.gpus.map((g) => g.holders?.map((h) => h.name))).toEqual([['glm'], ['glm'], ['small'], []]);
    expect(r.cards).toBe('4 × H100 80GB');
    expect(r.instances.map((i) => [i.name, i.status, i.gpuIds])).toEqual([
      ['glm', 'ready', ['0', '1']],
      ['small', 'ready', ['2']],
      ['gone', 'error', ['3']],
    ]);
  });

  it('includes a host with no GPU and marks it remote', () => {
    const rows = nodeRows([four, zai], []);
    const z = rows.find((r) => r.key === 'zai');
    expect(z?.remote).toBe(true);
    expect(z?.cards).toBe('');
    expect(rows.find((r) => r.key === 'a')?.remote).toBe(false);
  });

  it('says nothing about what a GPU holds on a host whose runtime does not report it', () => {
    const old = node('old', { devices: [dev('0')], models: [mod('glm', null)] });
    const r = nodeRows([old], [])[0];
    expect(r.gpus[0].holders).toBeNull();
    expect(r.instances[0].gpuIds).toBeNull();
  });

  it('takes memory and use from the metrics, memory from the report without them', () => {
    const withM = nodeRows([node('m', { devices: [dev('0', 5)], models: [] })], [metrics('m-host', [0.25])])[0];
    expect(withM.gpus[0]).toMatchObject({ utilization: 0.25, usedBytes: 40_000_000_000, uuid: 'GPU-uuid-0' });
    const without = nodeRows([node('m', { devices: [dev('0', 5)], models: [] })], [])[0];
    expect(without.gpus[0]).toMatchObject({ utilization: null, usedBytes: 5, totalBytes: 85_000_000_000 });
  });

  it('keeps a host only the metrics know, sorted by name', () => {
    const rows = nodeRows([four], [metrics('zz', [0.1])]);
    expect(rows.map((r) => r.name)).toEqual(['a-host', 'zz']);
    expect(rows[1].gpus[0].id).toBe('0');
  });

  it('shows a node under its host name, with the node id under that', () => {
    const r = nodeRows([four], [])[0];
    expect([r.name, r.sub]).toEqual(['a-host', 'a']);
  });
});

describe('nodeUp', () => {
  it('prefers the metrics, falls back to the resource manager health', () => {
    expect(nodeUp(true, { up: false })).toBe(false);
    expect(nodeUp(false, null)).toBe(false);
    expect(nodeUp(true, { up: null })).toBe(true);
    expect(nodeUp(null, null)).toBeNull();
  });
});

describe('instanceLine', () => {
  const [glm] = nodeRows([four], [])[0].instances;
  it('names state and GPUs', () => {
    expect(instanceLine(glm, true)).toEqual({ name: 'glm', state: 'Ready', gpus: 'GPU 0, 1' });
  });
  it('has no GPUs on a remote host, and flags a missing report', () => {
    expect(instanceLine(glm, false).gpus).toBeNull();
    expect(instanceLine({ ...glm, gpuIds: null }, true).gpus).toBe('GPUs not reported');
    expect(instanceLine({ ...glm, gpuIds: null, status: 'pending' }, true).gpus).toBeNull();
  });
  it('says the load phase while the node reports one, and the status when it does not', () => {
    const dl = {
      ...glm,
      status: 'loading',
      load: { phase: 'downloading' as const, started_at: '2026-12-01T10:00:00Z', download: { done: 4, total: 10 } },
    };
    expect(instanceLine(dl, true).state).toBe('Downloading weights 40%');
    expect(instanceLine({ ...dl, load: { phase: 'loading', started_at: '2026-12-01T10:00:00Z' } }, false).state).toBe(
      'Loading',
    );
    expect(instanceLine({ ...dl, load: undefined }, true).state).toBe('Loading');
    expect(instanceLine({ ...dl, status: 'ready', load: undefined }, true).state).toBe('Ready');
  });
  it('reads the phase from the node report', () => {
    const n = node('p', {
      devices: [dev('0', 1)],
      models: [
        {
          name: 'm',
          version: 'v1',
          bucket: '1',
          status: 'loading',
          ceiling: null,
          in_flight: null,
          queue: null,
          device_ids: ['0'],
          load: { phase: 'downloading', started_at: '2026-12-01T10:00:00Z', download: { done: 1, total: 2 } },
        },
      ],
    });
    expect(instanceLine(nodeRows([n], [])[0].instances[0], true).state).toBe('Downloading weights 50%');
  });
  it('adds the version when a name appears twice', () => {
    const two = node('t', {
      devices: [dev('0')],
      models: [mod('glm', ['0'], 'ready', 'v1'), mod('glm', ['0'], 'ready', 'v2')],
    });
    expect(nodeRows([two], [])[0].instances.map((i) => instanceLine(i, true).name)).toEqual(['glm v1', 'glm v2']);
  });
});

describe('totals', () => {
  it('sums memory over GPUs that report both, null when none does', () => {
    const [r] = nodeRows([four], [metrics('a-host', [0.5, 0.25, null, 0])]);
    expect(vramTotals(r.gpus)).toEqual({ used: 160_000_000_000, total: 320_000_000_000 });
    expect(vramTotals([])).toBeNull();
    expect(meanUtilisation(r.gpus)).toBeCloseTo(0.25);
    expect(meanUtilisation(nodeRows([four], [])[0].gpus)).toBeNull();
  });
  it('words states', () => {
    expect(stateWords('not_ready')).toBe('Not ready');
    expect(stateWords('')).toBe('No status');
  });
});

describe('model nodes', () => {
  const on = (node: string, status: string, ceiling: number | null = 4, in_flight: number | null = 1): ModelOnNode => ({
    node,
    host: node,
    healthy: true,
    status,
    ceiling,
    in_flight,
    queue: null,
  });
  it('lists a node once however many versions it serves', () => {
    const merged = mergeNodes([on('a', 'ready'), on('a', 'loading'), on('b', 'loading'), on('b', 'loading')]);
    expect(merged.map((x) => [x.node, x.status, x.ceiling, x.in_flight])).toEqual([
      ['a', 'ready', 8, 2],
      ['b', 'loading', 8, 2],
    ]);
  });
  it('joinModels counts nodes, not versions times nodes', () => {
    const view = (version: string) => ({
      model: 'gemma',
      version,
      bucket: '1',
      nodes: [on('a', 'ready'), on('b', 'loading')],
      ceiling: 8,
      in_flight: 2,
      queue: 0,
    });
    const [row] = joinModels([view('v1'), view('v2')], null);
    expect(row.nodes).toHaveLength(2);
    expect(row.ceiling).toBe(16);
  });
});

describe('a real report: the catalogue next to the loaded models', () => {
  const catalogue = Array.from({ length: 18 }, (_, i) => mod(`catalogue-${i}`, null, 'pending'));
  const real = node('real', {
    provider: 'zb',
    devices: [dev('0'), dev('1')],
    models: [...catalogue, mod('glm', ['0'], 'ready'), mod('broken', null, 'error')],
  });
  it('lists only the loaded and the failed as instances', () => {
    const r = nodeRows([real], [])[0];
    expect(r.instances.map((i) => [i.name, i.status])).toEqual([
      ['glm', 'ready'],
      ['broken', 'error'],
    ]);
    expect(r.gpus.map((g) => g.holders?.map((h) => h.name))).toEqual([['glm'], []]);
  });
  it('tells instances from catalogue entries', () => {
    expect(isInstance(mod('x', null, 'pending'))).toBe(false);
    expect(isInstance(mod('x', [], 'pending'))).toBe(false);
    // Real devnet nodes report catalogue entries as pending with a GPU id: still not an instance.
    expect(isInstance(mod('x', ['0'], 'pending'))).toBe(false);
    expect(isInstance(mod('x', null, 'loading'))).toBe(true);
    expect(isInstance(mod('x', null, 'error'))).toBe(true);
  });
});

describe('modelControls', () => {
  it('shows for a managed GPU host and is offline unless the node is up', () => {
    expect(modelControls({ managed: true, remote: false, up: true })).toEqual({ show: true, offline: false });
    expect(modelControls({ managed: true, remote: false, up: false })).toEqual({ show: true, offline: true });
    expect(modelControls({ managed: true, remote: false, up: null })).toEqual({ show: true, offline: true });
  });

  it('never shows for a remote API host or a row without a node id', () => {
    expect(modelControls({ managed: true, remote: true, up: true }).show).toBe(false);
    expect(modelControls({ managed: false, remote: false, up: true }).show).toBe(false);
  });

  it('marks rows from the node report as managed and metrics-only rows as not', () => {
    const rows = nodeRows(
      [node('a', { devices: [dev('0')], models: [] }), node('z', { devices: [], models: [] })],
      [{ node: 'only-metrics', version: null, up: true, last_seen: null, gpus: [] }],
    );
    expect(rows.map((r) => [r.key, modelControls(r).show])).toEqual([
      ['a', true],
      ['only-metrics', false],
      ['z', false],
    ]);
  });
});

describe('rowToOpen', () => {
  const rows = [{ key: 'a' }, { key: 'b' }];
  it('returns the node when a row has that key, else null', () => {
    expect(rowToOpen(rows, 'b')).toBe('b');
    expect(rowToOpen(rows, 'gone')).toBeNull();
    expect(rowToOpen(rows, null)).toBeNull();
  });
});

describe('gpuUse', () => {
  const g = (utilization: number | null, used: number | null, total: number | null) =>
    ({ id: '0', card: null, uuid: null, utilization, usedBytes: used, totalBytes: total, holders: [] }) as GpuRow;
  it('joins mean use and memory in GB', () => {
    expect(gpuUse([g(0.5, 40e9, 80e9), g(0.25, 20e9, 80e9)])).toEqual({ share: 0.375, text: '38% · 60/160 GB' });
  });
  it('keeps what one side reports and is null with neither', () => {
    expect(gpuUse([g(null, 40e9, 80e9)])).toEqual({ share: 0, text: '40/80 GB' });
    expect(gpuUse([g(0.1, null, null)])).toEqual({ share: 0.1, text: '10%' });
    expect(gpuUse([g(null, null, null)])).toBeNull();
    expect(gpuUse([])).toBeNull();
  });
});

describe('node order and model errors', () => {
  const served = (id: string, in_flight: number | null, first_seen?: string) => ({
    ...node(id, { devices: [dev('0')], models: [{ ...mod('glm', ['0']), in_flight }] }),
    first_seen,
  });

  it('orders serving nodes by requests in flight, then newest first seen, then name', () => {
    const nodes = [
      served('quiet-old', 0, '2026-01-01T00:00:00Z'),
      served('quiet-new', 0, '2026-12-01T00:00:00Z'),
      served('busy', 7, '2026-02-01T00:00:00Z'),
      served('unknown-a', null),
    ];
    const rows = nodeRows(
      nodes,
      nodes.map((n) => metrics(`${n.id}-host`, [0.5])),
    );
    expect(rows.map((r) => r.key)).toEqual(['busy', 'quiet-new', 'quiet-old', 'unknown-a']);
    expect(rows.find((r) => r.key === 'busy')?.inFlight).toBe(7);
  });

  it('carries a failed model’s reason and raw detail to its instance', () => {
    const failed = { ...mod('glm', ['0'], 'error'), error: 'Out of GPU memory', error_detail: 'CUDA OOM at …' };
    const [r] = nodeRows([node('n', { devices: [dev('0')], models: [failed] })], []);
    expect(r.instances[0].error).toBe('Out of GPU memory');
    expect(r.instances[0].error_detail).toBe('CUDA OOM at …');
  });
});

describe('node status groups', () => {
  it('sorts up first, then loading, then down; by name within a group', () => {
    const nodes = [
      node('c-down', { devices: [dev('0')], models: [mod('glm', ['0'])] }),
      node('b-loading', {
        devices: [dev('0')],
        models: [
          { ...mod('glm', ['0'], 'loading'), load: { phase: 'loading' as const, started_at: '2026-12-01T10:00:00Z' } },
        ],
      }),
      node('a-up', { devices: [dev('0')], models: [mod('glm', ['0'])] }),
      node('0-up', { devices: [dev('0')], models: [mod('glm', ['0'])] }),
    ];
    const rows = nodeRows(nodes, [
      metrics('c-down-host', [null], false),
      metrics('b-loading-host', [0.1]),
      metrics('a-up-host', [0.5]),
      metrics('0-up-host', [0.5]),
    ]);
    expect(rows.map((r) => r.key)).toEqual(['0-up', 'a-up', 'b-loading', 'c-down']);
    expect(rows.map(nodeGroup)).toEqual([0, 0, 1, 4]);
  });

  it('a down node shows its models as was loaded, not ready', () => {
    const rows = nodeRows(
      [node('n', { devices: [dev('0')], models: [mod('glm', ['0'])] })],
      [metrics('n-host', [null], false)],
    );
    expect(rows[0].instances[0].stale).toBe('stopped');
    expect(instanceState(rows[0].instances[0])).toBe('was loaded');
    expect(rows[0].gpus[0].holders?.[0].stale).toBe('stopped');
  });

  it('markStale words a stopping host Stopping and leaves a running one alone', () => {
    const [r] = nodeRows([node('n', { devices: [dev('0')], models: [mod('glm', ['0'])] })], [metrics('n-host', [0.4])]);
    expect(instanceState(markStale(r, 'stopping').instances[0])).toBe('Stopping');
    expect(markStale(r, null)).toBe(r);
    expect(instanceState(r.instances[0])).toBe('Ready');
  });

  it('shows the engine step while loading, with a bar when it has a counter', () => {
    const loading = (step_done?: number, step_total?: number) =>
      nodeRows(
        [
          node('n', {
            devices: [dev('0')],
            models: [
              {
                ...mod('glm', ['0'], 'loading'),
                load: {
                  phase: 'loading' as const,
                  started_at: '2026-12-01T10:00:00Z',
                  step: { name: 'weights' as const, done: step_done, total: step_total },
                },
              },
            ],
          }),
        ],
        [metrics('n-host', [0.1])],
      )[0].instances[0];
    expect(instanceState(loading(127, 282))).toBe('Loading weights 127/282');
    expect(instanceBar(loading(127, 282))).toBe(45);
    expect(instanceBar(loading())).toBeNull();
    expect(instanceState(loading())).toBe('Loading weights');
  });
});
