import { describe, expect, it } from 'vitest';

import { compareNodes, GROUP, type Orderable } from './nodeOrder';

const o = (over: Partial<Orderable>): Orderable => ({
  group: GROUP.serving,
  inFlight: 0,
  since: null,
  name: 'n',
  key: 'k',
  ...over,
});
const order = (list: Orderable[]) => [...list].sort(compareNodes).map((x) => x.key);

describe('compareNodes', () => {
  it('orders the status groups serving, loading, booting, stopped, down', () => {
    const list = [GROUP.down, GROUP.stopped, GROUP.booting, GROUP.loading, GROUP.serving].map((group) =>
      o({ group, key: `${group}` }),
    );
    expect(order(list)).toEqual(['0', '1', '2', '3', '4']);
  });

  it('puts the busier node first within a group, whatever its age', () => {
    expect(
      order([
        o({ key: 'quiet-new', inFlight: 1, since: '2026-12-01T00:00:00Z' }),
        o({ key: 'busy-old', inFlight: 9, since: '2026-01-01T00:00:00Z' }),
      ]),
    ).toEqual(['busy-old', 'quiet-new']);
  });

  it('puts the newest first at equal load, undated ones last', () => {
    expect(
      order([
        o({ key: 'undated' }),
        o({ key: 'old', since: '2026-01-01T00:00:00Z' }),
        o({ key: 'new', since: '2026-12-01T00:00:00Z' }),
        o({ key: 'bad-date', since: 'yesterday' }),
      ]),
    ).toEqual(['new', 'old', 'bad-date', 'undated']);
  });

  it('breaks the last ties by name, then key, and a group beats load', () => {
    expect(
      order([
        o({ key: '2', name: 'b' }),
        o({ key: '1', name: 'a' }),
        o({ key: '0', name: 'a' }),
        o({ key: 'down', group: GROUP.down, inFlight: 99 }),
      ]),
    ).toEqual(['0', '1', '2', 'down']);
  });
});
