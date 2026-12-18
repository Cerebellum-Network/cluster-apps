import type { EarnedDay, EarnedEra, Earnings } from '~/api/earnings';
import type { ProviderInvite } from '~/api/join';

import { shortTime } from '~/format';

import { machineName } from './connectModel';
import { cere } from './customerModel';

/**
 * What the provider's Overview and Earnings pages show, from two reads: the
 * wallet's machines (GET /invites/mine/all) and the provider account's
 * rewards (GET /earnings, the chain's payout events). Nothing here is
 * estimated: a figure with no source is left out, not guessed.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** CERE from planck, for a figure: whole CERE from 1,000, two decimals from 1, three significant digits below. */
export function cereText(planck: string | null | undefined): string {
  const n = cere(planck);
  if (n === 0) return '0';
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 1) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toLocaleString('en-US', { maximumSignificantDigits: 3 });
}

const big = (s: string | null | undefined) => (s && /^\d+$/.test(s) ? BigInt(s) : 0n);

/** The last 24 hours against the 24 before, in words. */
export function dayChange(last: string, prev: string): string {
  const l = big(last);
  const p = big(prev);
  if (p === 0n) return l === 0n ? 'Nothing paid in the 24 hours before either' : 'Nothing paid in the 24 hours before';
  const pct = Math.round((Number(l - p) / Number(p)) * 100);
  if (pct === 0) return 'About the same as the 24 hours before';
  return `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on the 24 hours before`;
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** One bar per UTC day, the last `n` days up to today, a day with no payout as 0. */
export function dayBars(days: EarnedDay[], n: number, now: number): { day: string; planck: string }[] {
  const byDay = new Map(days.map((d) => [d.day, d.rewarded]));
  return Array.from({ length: n }, (_, i) => {
    const day = utcDay(now - (n - 1 - i) * DAY);
    return { day, planck: byDay.get(day) ?? '0' };
  });
}

/** From when a machine's hours count: its first kept hour, never before it first reported. None without kept hours. */
export function hoursSince(m: { registered_at: string; reported_since?: string }): string | null {
  if (!m.reported_since) return null;
  return Date.parse(m.reported_since) > Date.parse(m.registered_at) ? m.reported_since : m.registered_at;
}

/** In the cluster now: the node joined and the invite stands. */
export const inCluster = (inv: ProviderInvite) =>
  inv.status !== 'revoked' && inv.status !== 'expired' && inv.join?.stage === 'joined';

/**
 * Of the hours since each machine in the cluster first reported (within the
 * last 30 UTC days), how many it reported in. Null when none is in the
 * cluster or the backend sent no hours.
 */
export function uptime(invites: ProviderInvite[], now: number): { reported: number; possible: number } | null {
  let reported = 0;
  let possible = 0;
  let any = false;
  for (const inv of invites) {
    const m = inv.machine;
    const since = m ? hoursSince(m) : null;
    if (!inCluster(inv) || !m?.reported_days?.length || !since) continue;
    any = true;
    for (const d of m.reported_days) {
      const p = possibleHours(d.day, since, now);
      possible += p;
      reported += Math.min(d.hours, p);
    }
  }
  return any && possible > 0 ? { reported, possible } : null;
}

/** The clock hours of a UTC day a machine could report in: from the hour it first reported to the current hour. */
export function possibleHours(day: string, since: string, now: number): number {
  const start = Date.parse(`${day}T00:00:00Z`);
  const from = Math.max(start, Math.floor(Date.parse(since) / HOUR) * HOUR);
  const to = Math.min(start + DAY, Math.floor(now / HOUR) * HOUR + HOUR);
  return to > from ? Math.round((to - from) / HOUR) : 0;
}

export const uptimeText = (u: { reported: number; possible: number }) => {
  const pct = (u.reported / u.possible) * 100;
  return `${pct >= 99.95 ? '100' : pct.toFixed(1)}%`;
};

/** Machines in the cluster that stopped reporting: they get no work until they report again. */
export function offline(invites: ProviderInvite[]): { id: string; name: string; since: string }[] {
  return invites
    .filter((inv) => inCluster(inv) && inv.machine && !inv.machine.online)
    .map((inv) => ({ id: inv.id, name: machineName(inv.machine, 'New machine'), since: inv.machine!.last_report_at }));
}

export interface Happening {
  at: string;
  text: string;
}

/** The latest things that happened to the provider's nodes and payouts, newest first. */
export function recent(earnings: Earnings | null, invites: ProviderInvite[], limit = 6): Happening[] {
  const out: Happening[] = [];
  for (const e of (earnings?.eras ?? []).slice(0, 3)) {
    if (e.paid_at)
      out.push({ at: e.paid_at, text: `Payout of ${cereText(e.rewarded)} CERE for era ${e.era} reached your wallet` });
  }
  for (const inv of invites) {
    const name = machineName(inv.machine, 'New machine');
    const a = inv.allowlist;
    if (a?.added_at) out.push({ at: a.added_at, text: `${name} joined the cluster` });
    if (inv.left_at) out.push({ at: inv.left_at, text: `You took ${name} out of the cluster` });
    // A queue entry also closes when the node joined (reason "joined"): only a revoke takes the node out.
    else if (a?.removed_at && a.reason === 'revoked')
      out.push({ at: a.removed_at, text: `The cluster removed ${name}` });
    if (inCluster(inv) && inv.machine && !inv.machine.online)
      out.push({ at: inv.machine.last_report_at, text: `${name} stopped reporting` });
  }
  return out.sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).slice(0, limit);
}

/** Paid less than the payout meant to: the cluster's pool fell short. Planck, "0" when paid in full. */
export function shortfall(e: { rewarded: string; expected: string }): string {
  const d = big(e.expected) - big(e.rewarded);
  return d > 0n ? d.toString() : '0';
}

/** How often the cluster pays, from the gaps between the newest paid eras: the median, in minutes. */
export function payEveryMinutes(eras: EarnedEra[]): number | null {
  const times = eras
    .map((e) => (e.paid_at ? Date.parse(e.paid_at) : NaN))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => b - a);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push((times[i - 1] - times[i]) / 60_000);
  if (gaps.length < 2) return null;
  gaps.sort((a, b) => a - b);
  return Math.round(gaps[Math.floor(gaps.length / 2)]);
}

export const everyText = (min: number) =>
  min < 90 ? `about every ${min} min` : `about every ${Math.round(min / 60)} h`;

/**
 * Minutes since the cluster's last payout when that is well past its usual
 * pace (three gaps, and at least an hour); null while payouts keep coming or
 * the pace is unknown.
 */
export function payoutsLate(
  lastPaid: { paid_at: string | null } | null | undefined,
  everyMin: number | null,
  now: number,
): number | null {
  if (!lastPaid?.paid_at || !everyMin) return null;
  const since = (now - Date.parse(lastPaid.paid_at)) / 60_000;
  return since > Math.max(3 * everyMin, 60) ? Math.round(since) : null;
}

/**
 * What the totals of a `days` window leave out, in a sentence; null when every
 * era of the window was read whole. An era not read is not an era that paid
 * nothing, so a page must not count it as either.
 */
export function notKnown(
  e: Pick<Earnings, 'known_since' | 'unread_eras' | 'filling_in'>,
  days: number,
  now: number,
): string | null {
  const parts: string[] = [];
  if (e.unread_eras > 0)
    parts.push(
      e.unread_eras === 1
        ? '1 era of this period is not read from the chain yet, so its rewards are not in these totals'
        : `${e.unread_eras.toLocaleString('en-US')} eras of this period are not read from the chain yet, so their rewards are not in these totals`,
    );
  if (e.filling_in && (!e.known_since || Date.parse(e.known_since) > now - days * DAY))
    parts.push(
      e.known_since
        ? `older payouts are still being read: known from ${shortTime(e.known_since)}`
        : 'the cluster’s payouts are still being read',
    );
  if (parts.length === 0) return null;
  const s = parts.join('; ');
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

/** How old the backend's last read of the chain's payouts may be before a page says so. */
export const READ_STALE_MIN = 30;

/**
 * Minutes since the backend last read the chain's payouts, when that is past
 * READ_STALE_MIN (-1: it has never finished a read); null while reads keep
 * coming. While stale, a quiet cluster is our gap, not the cluster's.
 */
export function readStale(e: Pick<Earnings, 'last_read_at'>, now: number): number | null {
  if (!e.last_read_at) return -1;
  const since = Math.round((now - Date.parse(e.last_read_at)) / 60_000);
  return since > READ_STALE_MIN ? since : null;
}

/** A share the chain keeps as a Perquintill (10^18 is all of it), as a percent. */
export function shareText(perquintill: bigint): string {
  const hundredths = Number((perquintill * 10_000n + 500_000_000_000_000_000n) / 1_000_000_000_000_000_000n);
  return `${(hundredths / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
}

export const minutesText = (min: number) =>
  min < 60
    ? `${min} min`
    : min < 48 * 60
      ? `${Math.floor(min / 60)} h ${min % 60} min`
      : `${Math.round(min / 1440)} days`;

/**
 * The newest eras (polled, so new ones appear on top) and the eras loaded so
 * far: each era once, newest first. Keep every era shown in `loaded` when a
 * page comes in, so an era a poll pushed out of the newest stays in the list.
 */
export function withOlder<T extends { era: number }>(newest: T[], loaded: T[]): T[] {
  const byEra = new Map<number, T>();
  for (const e of [...loaded, ...newest]) byEra.set(e.era, e);
  return [...byEra.values()].sort((a, b) => b.era - a.era);
}
