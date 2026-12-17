import { describe, expect, it } from 'vitest';

import type { NodeEarning, NodeUsed } from '~/api/earnings';
import type { HourLoad, Machine } from '~/api/join';

import { disk, earningOf, hourBars, kindRows, onFor, share, workText } from './nodeHealthModel';

const used = (p: Partial<NodeUsed> = {}): NodeUsed => ({
  puts: 95,
  gets: 100,
  stored_bytes: 1_669_385,
  transferred_bytes: 1_669_385,
  cpu_units: 0,
  ram_units: 0,
  gpu_units: 0,
  ...p,
});
const node = (p: Partial<NodeEarning> = {}): NodeEarning => ({
  node_key: 'ab',
  used: used(),
  earned: '231969230',
  earned_by: { storage: '300000', delivery: '230000', requests: '231439230', compute: '0' },
  verifying_eras: 0,
  hours: [],
  ...p,
});

describe('a node’s work', () => {
  it('is found by the node key', () => {
    const all = { account: 'w', hours_back: 24, nodes: [node()], not_split: { eras: 0, rewarded: '0' } };
    expect(earningOf(all, 'ab')?.earned).toBe('231969230');
    expect(earningOf(all, 'cd')).toBeNull();
    expect(earningOf(null, 'ab')).toBeNull();
    expect(earningOf(all, null)).toBeNull();
  });

  it('reads as data delivered and requests served', () => {
    expect(workText(used())).toEqual({ main: '1.7 MB', sub: '195 requests' });
    expect(workText(used({ puts: 1, gets: 0, transferred_bytes: 0 }))).toEqual({ main: '0 B', sub: '1 request' });
  });

  it('has a compute row only when there was compute', () => {
    expect(kindRows(node()).map((r) => r.kind)).toEqual(['Requests', 'Storage', 'Delivery']);
    const gpu = node({ used: used({ gpu_units: 5 }) });
    expect(kindRows(gpu).map((r) => r.kind)).toContain('Compute');
  });
});

describe('a machine’s load', () => {
  const now = Date.parse('2026-12-17T13:20:00Z');
  const load = (hour: string, cpu: number): HourLoad => ({
    hour,
    cpu_percent: cpu,
    memory_used_mb: 700,
    net_in_bytes_per_s: 0,
    net_out_bytes_per_s: 0,
  });

  it('is one bar per hour up to now, a missing hour left as a gap', () => {
    const bars = hourBars(
      [load('2026-12-16T13:00:00Z', 9), load('2026-12-17T11:00:00Z', 5), load('2026-12-17T13:00:00Z', 0)],
      now,
      (h) => h.cpu_percent,
      (h) => `${h.cpu_percent}%`,
    );
    expect(bars).toHaveLength(24);
    expect(bars[23]).toEqual({ hour: '2026-12-17T13:00:00.000Z', value: 0, text: '0%' });
    expect(bars[22]).toMatchObject({ value: null, text: 'no report' });
    expect(bars[21].value).toBe(5);
    expect(bars[0].hour).toBe('2026-12-16T14:00:00.000Z');
    expect(hourBars(undefined, now, () => 1, String).every((b) => b.value === null)).toBe(true);
  });

  it('counts the used disk only when the agent reports its size', () => {
    const m = (load?: object) =>
      ({ report: { hardware: { cpus: 4, memory_mb: 1, disk_free_gb: 432 }, load } }) as unknown as Machine;
    expect(disk(m({ disk_total_gb: 436 }))).toEqual({ usedGB: 4, totalGB: 436 });
    expect(disk(m())).toBeNull();
  });

  it('reads in words', () => {
    expect([share(0.55), share(42.4), share(100)]).toEqual(['0.6%', '42%', '100%']);
    expect([onFor(20), onFor(14_516), onFor(5 * 86_400)]).toEqual(['1 min', '4 h', '5 days']);
  });
});
