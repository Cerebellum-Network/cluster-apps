import { describe, expect, it } from 'vitest';

import type { EarnedEra, Earnings } from '~/api/earnings';
import type { Machine, ProviderInvite } from '~/api/join';

import {
  cereText,
  dayBars,
  dayChange,
  offline,
  minutesText,
  notKnown,
  readStale,
  shareText,
  payEveryMinutes,
  payoutsLate,
  possibleHours,
  recent,
  shortfall,
  uptime,
  uptimeText,
  withOlder,
} from './providerModel';

const NOW = Date.parse('2026-12-14T10:30:00Z');
const KEY = 'cd'.repeat(32);
const CERE = 10_000_000_000n;

const machine = (p: Partial<Machine> = {}): Machine => ({
  node_key: KEY,
  registered_at: '2026-12-13T08:15:00Z',
  last_report_at: '2026-12-14T10:29:00Z',
  skew_ms: 0,
  reports: 10,
  stage: 'connected',
  online: true,
  report: { v: 1, cluster: 'ce1e', node_key: KEY, sent_at: '', stage: 'connected', mode: 'storage', installer: '0.1' },
  ...p,
});

const joined = (p: Partial<ProviderInvite> = {}): ProviderInvite => ({
  id: 'inv_' + Math.random(),
  status: 'machine_registered',
  expires_at: '',
  claimed_at: '',
  revoked_at: null,
  join_code: null,
  cluster: { id: 'ce1e', name: '' },
  join: { stage: 'joined', since: 1, read_in: 1, stash: null, updated_at: '' },
  machine: machine(),
  ...p,
});

const era = (n: number, paidAt: string | null, rewarded: string, expected = rewarded): EarnedEra => ({
  era: n,
  paid_at: paidAt,
  rewarded,
  expected,
});

describe('cereText', () => {
  it('reads planck as CERE at a size that fits the amount', () => {
    expect(cereText('0')).toBe('0');
    expect(cereText('66695009')).toBe('0.00667');
    expect(cereText(String(12n * CERE + CERE / 4n))).toBe('12.25');
    expect(cereText(String(4434n * CERE))).toBe('4,434');
    expect(cereText('not a number')).toBe('0');
  });
});

describe('dayChange', () => {
  it('compares the last 24 hours with the 24 before', () => {
    expect(dayChange('120', '100')).toBe('Up 20% on the 24 hours before');
    expect(dayChange('65', '100')).toBe('Down 35% on the 24 hours before');
    expect(dayChange('100', '100')).toBe('About the same as the 24 hours before');
    expect(dayChange('5', '0')).toBe('Nothing paid in the 24 hours before');
    expect(dayChange('0', '0')).toBe('Nothing paid in the 24 hours before either');
  });
});

describe('days', () => {
  const days = [
    { day: '2026-12-01', eras: 3, rewarded: '9', expected: '9' },
    { day: '2026-12-08', eras: 72, rewarded: '100', expected: '100' },
    { day: '2026-12-14', eras: 31, rewarded: '40', expected: '40' },
  ];
  it('fills the days with no payout with zero, today last', () => {
    const bars = dayBars(days, 7, NOW);
    expect(bars.map((b) => b.day)).toEqual([
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ]);
    expect(bars.map((b) => b.planck)).toEqual(['100', '0', '0', '0', '0', '0', '40']);
  });
});

describe('uptime', () => {
  it('counts the hours a day could have, from the first report to now', () => {
    expect(possibleHours('2026-12-13', '2026-12-13T08:15:00Z', NOW)).toBe(16); // 08:00 to midnight
    expect(possibleHours('2026-12-14', '2026-12-13T08:15:00Z', NOW)).toBe(11); // midnight to the 10:00 hour
    expect(possibleHours('2026-12-12', '2026-12-13T08:15:00Z', NOW)).toBe(0);
  });

  it('is the share of those hours the machines in the cluster reported in', () => {
    const days = [
      { day: '2026-12-12', hours: 0 },
      { day: '2026-12-13', hours: 15 },
      { day: '2026-12-14', hours: 11 },
    ];
    const u = uptime(
      [joined({ machine: machine({ reported_days: days, reported_since: '2026-12-13T08:00:00Z' }) })],
      NOW,
    );
    expect(u).toEqual({ reported: 26, possible: 27 });
    expect(uptimeText(u!)).toBe('96.3%');
  });

  it('leaves out machines that are not in the cluster, and says nothing without one', () => {
    const days = [{ day: '2026-12-14', hours: 11 }];
    const since = '2026-12-14T00:00:00Z';
    const left = joined({ status: 'revoked', machine: machine({ reported_days: days, reported_since: since }) });
    const connecting = joined({ join: null, machine: machine({ reported_days: days, reported_since: since }) });
    expect(uptime([left, connecting], NOW)).toBeNull();
    expect(uptime([joined()], NOW)).toBeNull(); // a backend that sends no hours
  });

  it('counts only from the first hour the backend kept, not from when the machine connected', () => {
    // Connected Dec 13 08:15, but the backend kept hours from Dec 14 09:00: 2 hours to now (09 and 10).
    const m = machine({ reported_days: [{ day: '2026-12-14', hours: 2 }], reported_since: '2026-12-14T09:00:00Z' });
    expect(uptime([joined({ machine: m })], NOW)).toEqual({ reported: 2, possible: 2 });
  });

  it('never reads more than 100%', () => {
    const u = uptime(
      [
        joined({
          machine: machine({
            reported_days: [{ day: '2026-12-14', hours: 24 }],
            reported_since: '2026-12-13T08:00:00Z',
          }),
        }),
      ],
      NOW,
    );
    expect(u).toEqual({ reported: 11, possible: 11 });
    expect(uptimeText(u!)).toBe('100%');
  });
});

describe('offline and recent', () => {
  const down = joined({
    id: 'inv_down',
    machine: machine({ online: false, last_report_at: '2026-12-14T08:00:00Z' }),
    allowlist: {
      node_key: KEY,
      state: 'added',
      reason: null,
      requests: 1,
      requested_at: '',
      added_at: '2026-12-13T09:00:00Z',
      added_in: null,
      removed_at: null,
      removed_in: null,
      note: '',
    },
  });
  const left = joined({
    status: 'revoked',
    left_at: '2026-12-12T09:00:00Z',
    join: { stage: 'left', since: 1, read_in: 1, stash: null, updated_at: '' },
  });

  it('names the nodes in the cluster that stopped reporting', () => {
    expect(offline([down, left, joined()])).toEqual([
      { id: 'inv_down', name: `node ${KEY.slice(0, 6)}…${KEY.slice(-4)}`, since: '2026-12-14T08:00:00Z' },
    ]);
  });

  it('lists payouts and node events, newest first', () => {
    const earnings = { eras: [era(9, '2026-12-14T10:20:00Z', String(CERE)), era(8, null, '5')] } as Earnings;
    const texts = recent(earnings, [down, left]).map((h) => h.text);
    expect(texts).toEqual([
      'Payout of 1.00 CERE for era 9 reached your wallet',
      `node ${KEY.slice(0, 6)}…${KEY.slice(-4)} stopped reporting`,
      `node ${KEY.slice(0, 6)}…${KEY.slice(-4)} joined the cluster`,
      `You took node ${KEY.slice(0, 6)}…${KEY.slice(-4)} out of the cluster`,
    ]);
  });
});

describe('recent: queue entries', () => {
  const entry = (reason: string) => ({
    node_key: KEY,
    state: 'removed' as const,
    reason,
    requests: 1,
    requested_at: '',
    added_at: '2026-12-13T09:00:00Z',
    added_in: null,
    removed_at: '2026-12-13T09:00:02Z',
    removed_in: null,
    note: '',
  });
  it('reads a queue entry that closed because the node joined as a join, not a removal', () => {
    const texts = recent(null, [joined({ allowlist: entry('joined') })]).map((h) => h.text);
    expect(texts).toEqual([`node ${KEY.slice(0, 6)}…${KEY.slice(-4)} joined the cluster`]);
  });
  it('says the cluster removed the node only after a revoke', () => {
    const inv = joined({ status: 'revoked', allowlist: entry('revoked') });
    expect(recent(null, [inv]).map((h) => h.text)[0]).toBe(
      `The cluster removed node ${KEY.slice(0, 6)}…${KEY.slice(-4)}`,
    );
  });
});

describe('payouts', () => {
  it('is short only when paid less than meant', () => {
    expect(shortfall({ rewarded: '80', expected: '100' })).toBe('20');
    expect(shortfall({ rewarded: '100', expected: '100' })).toBe('0');
    expect(shortfall({ rewarded: '100', expected: '90' })).toBe('0');
  });

  it('says how often the cluster paid lately, by the median gap', () => {
    const at = (min: number) => new Date(NOW - min * 60_000).toISOString();
    expect(payEveryMinutes([era(5, at(0), '1'), era(4, at(20), '1'), era(3, at(40), '1'), era(1, at(100), '1')])).toBe(
      20,
    );
    expect(payEveryMinutes([era(5, at(0), '1'), era(4, at(20), '1')])).toBeNull();
  });
});

describe('late payouts', () => {
  const at = (min: number) => ({ paid_at: new Date(NOW - min * 60_000).toISOString() });
  it('speaks up only well past the usual pace', () => {
    expect(payoutsLate(at(50), 20, NOW)).toBeNull(); // under an hour
    expect(payoutsLate(at(220), 20, NOW)).toBe(220);
    expect(payoutsLate(at(150), 60, NOW)).toBeNull(); // hourly eras: under three gaps
    expect(payoutsLate(at(500), null, NOW)).toBeNull();
    expect(payoutsLate(null, 20, NOW)).toBeNull();
  });
  it('says how long in words', () => {
    expect(minutesText(45)).toBe('45 min');
    expect(minutesText(220)).toBe('3 h 40 min');
    expect(minutesText(4320)).toBe('3 days');
  });
});

describe('older eras', () => {
  const e = (era: number, rewarded = '1') => ({ era, rewarded });
  it('lists the newest and the loaded eras, each once, newest first', () => {
    expect(withOlder([e(9), e(8), e(7)], [e(9), e(8), e(7), e(6), e(5)]).map((x) => x.era)).toEqual([9, 8, 7, 6, 5]);
    // A poll pushed era 7 out of the newest: it stays, from what was loaded.
    expect(withOlder([e(10), e(9), e(8)], [e(9), e(8), e(7), e(6)]).map((x) => x.era)).toEqual([10, 9, 8, 7, 6]);
    expect(withOlder([], [e(3)]).map((x) => x.era)).toEqual([3]);
  });
  it('takes the polled copy of an era it has twice', () => {
    expect(withOlder([e(9, '2')], [e(9, '1')])[0].rewarded).toBe('2');
  });
});

describe('what is not known', () => {
  const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
  const known = { known_since: ago(40), unread_eras: 0, filling_in: false };
  it('says nothing when every era of the window was read whole', () => {
    expect(notKnown(known, 30, NOW)).toBeNull();
    // Still reading eras older than the window: this window is whole.
    expect(notKnown({ ...known, filling_in: true }, 30, NOW)).toBeNull();
  });
  it('counts the eras not read', () => {
    expect(notKnown({ ...known, unread_eras: 1 }, 30, NOW)).toBe(
      '1 era of this period is not read from the chain yet, so its rewards are not in these totals.',
    );
    expect(notKnown({ ...known, unread_eras: 1200 }, 30, NOW)).toMatch(/^1,200 eras of this period are not read/);
  });
  it('says the window is still being read', () => {
    expect(notKnown({ ...known, known_since: ago(3), filling_in: true }, 30, NOW)).toMatch(
      /^Older payouts are still being read: known from /,
    );
    expect(notKnown({ known_since: null, unread_eras: 2, filling_in: true }, 30, NOW)).toMatch(
      /in these totals; the cluster’s payouts are still being read\.$/,
    );
    // Nothing older left to read: the chain has no older payouts, nothing is unknown.
    expect(notKnown({ ...known, known_since: ago(3) }, 30, NOW)).toBeNull();
  });
});

describe('stale reads', () => {
  const at = (min: number) => ({ last_read_at: new Date(NOW - min * 60_000).toISOString() });
  it('speaks up when the backend has not read the chain lately', () => {
    expect(readStale(at(2), NOW)).toBeNull();
    expect(readStale(at(30), NOW)).toBeNull();
    expect(readStale(at(31), NOW)).toBe(31);
    expect(readStale({ last_read_at: null }, NOW)).toBe(-1);
  });
});

describe('fee shares', () => {
  it('reads a Perquintill as a percent', () => {
    expect(shareText(100_000_000_000_000_000n)).toBe('10%');
    expect(shareText(12_345_000_000_000_000n)).toBe('1.23%');
    expect(shareText(12_355_000_000_000_000n)).toBe('1.24%');
    expect(shareText(0n)).toBe('0%');
    expect(shareText(1_000_000_000_000_000_000n)).toBe('100%');
  });
});
