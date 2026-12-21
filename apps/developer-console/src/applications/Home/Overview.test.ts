import { describe, expect, it } from 'vitest';

import { attentionItems, barShowsMoney } from './Overview';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const sb = (id: string, exit_kind: string | null, ended_at: string | null) =>
  ({ id, exit_kind, exit_reason: exit_kind === 'oom' ? 'oom_killed' : 'terminated', ended_at, resources: {} }) as never;

describe('attentionItems', () => {
  it('is empty when nothing needs the developer', () => {
    expect(attentionItems({ balance: 5, runwayDays: 40, sandboxes: [], refused: [], now: NOW })).toEqual([]);
  });

  it('puts an empty balance first and links Add funds', () => {
    const items = attentionItems({ balance: 0, runwayDays: null, sandboxes: [], refused: [], now: NOW });
    expect(items[0]).toMatchObject({ title: 'Your balance is $0', to: '/billing?add=1' });
  });

  it('warns when the balance runs out within three days', () => {
    const [i] = attentionItems({ balance: 2, runwayDays: 1.6, sandboxes: [], refused: [], now: NOW });
    expect(i.title).toBe('Your balance runs out in about 2 days');
  });

  it('lists sandboxes that ended on something fixable in the last day, not terminates or old ones', () => {
    const items = attentionItems({
      balance: 5,
      runwayDays: null,
      sandboxes: [
        sb('sb-oom', 'oom', '2026-12-15T11:00:00Z'),
        sb('sb-term', 'terminated', '2026-12-15T11:00:00Z'),
        sb('sb-old', 'oom', '2026-12-13T11:00:00Z'),
      ],
      refused: [],
      now: NOW,
    });
    expect(items.map((i) => i.to)).toEqual(['/sandboxes/list/sb-oom']);
  });

  it('groups refused requests by host', () => {
    const items = attentionItems({
      balance: 5,
      runwayDays: null,
      sandboxes: [],
      refused: [
        { host: 'api.github.com', count: 2, sandboxId: 'sb-1' },
        { host: 'api.github.com', count: 3, sandboxId: 'sb-2' },
      ],
      now: NOW,
    });
    expect(items).toHaveLength(1);
    expect(items[0].detail).toMatch(/^5 times/);
  });

  it('leaves the balance to the account bar when the bar is saying it', () => {
    const zero = { balance: 0, runwayDays: null, sandboxes: [], refused: [], now: NOW };
    expect(attentionItems({ ...zero, moneyInBar: true })).toEqual([]);
    const low = { balance: 2, runwayDays: 1.6, sandboxes: [], refused: [], now: NOW };
    expect(attentionItems({ ...low, moneyInBar: true })).toEqual([]);
  });
});

describe('barShowsMoney', () => {
  const none = { cardStrip: null, payments: [] };

  it('is true when the bar shows the $0 or the runway line', () => {
    expect(barShowsMoney({ ...none, balance: 0, runwayDays: null })).toBe(true);
    expect(barShowsMoney({ ...none, balance: 2, runwayDays: 1.5 })).toBe(true);
  });

  it('is false when the bar shows something else, or nothing', () => {
    expect(barShowsMoney({ ...none, balance: 50, runwayDays: 40 })).toBe(false);
    expect(
      barShowsMoney({ balance: 0, runwayDays: null, cardStrip: 'Add a card for $5 of credit.', payments: [] }),
    ).toBe(false);
  });
});
