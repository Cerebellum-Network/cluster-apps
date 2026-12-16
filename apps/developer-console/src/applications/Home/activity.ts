/**
 * The arithmetic behind Home's Activity charts, apart from React: the range
 * switch, the time grid every chart shares, counting and summing into it,
 * sandbox spend estimated from run time × size, totals against the equal
 * window before, and the three charts' series. Pure.
 */
import { usd } from '~/billing/format';
import type { Part } from '~/billing/useMonthUsage';
import { METRICS_KEPT_MS, type UnitPrices } from '~/billing/usage';
import { isLive, type ExitKind, type Sandbox } from '~/compute/types';
import type { Series } from '~/inference/metricsApi';
import { stepsByModel, usageRows, usageTiles, type UsageWindow } from '~/inference/usageMath';
import type { UsageData, UsageState } from '~/inference/usageReads';
import { chartPalette } from '~/theme/tokens';

export type ActivityRange = '24h' | '7d' | '30d';

export const ACTIVITY_RANGES: ActivityRange[] = ['24h', '7d', '30d'];
export const DEFAULT_RANGE: ActivityRange = '7d';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const RANGE_MS: Record<ActivityRange, number> = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY };
/**
 * One point per hour over a day, per 6 hours over a week or a month: enough
 * points for a line's shape, few enough that counts of sandboxes aren't a
 * comb of zeros. Each is a whole number of the Usage page's bars for the
 * same range (15 min, 1 h, 6 h).
 */
export const GRID_STEP_MS: Record<ActivityRange, number> = { '24h': HOUR, '7d': 6 * HOUR, '30d': 6 * HOUR };

export const RANGE_LABEL: Record<ActivityRange, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
export const RANGE_PREVIOUS: Record<ActivityRange, string> = {
  '24h': 'previous 24 hours',
  '7d': 'previous 7 days',
  '30d': 'previous 30 days',
};

/** A figure against the previous period. `pct` is the absolute change in percent. */
export type Delta =
  | { kind: 'up' | 'down'; pct: number }
  | { kind: 'flat' }
  /** Something now, nothing before. */
  | { kind: 'new' }
  /** Nothing either time. */
  | { kind: 'none' };

/** Null when the previous period isn't known (not read, or read only in part). */
export function delta(current: number, previous: number | null): Delta | null {
  if (previous == null || !Number.isFinite(previous) || !Number.isFinite(current)) return null;
  if (previous <= 0) return current > 0 ? { kind: 'new' } : { kind: 'none' };
  const ratio = (current - previous) / previous;
  const pct = Math.abs(ratio) * 100;
  if (pct < 0.05) return { kind: 'flat' };
  return { kind: ratio > 0 ? 'up' : 'down', pct };
}

/** "▲ 12%", "▼ 3.4%", "0%", "New", "–". */
export function deltaText(d: Delta): string {
  switch (d.kind) {
    case 'up':
    case 'down': {
      const n = d.pct >= 10 ? Math.round(d.pct).toLocaleString('en-US') : d.pct.toFixed(1).replace(/\.0$/, '');
      return `${d.kind === 'up' ? '▲' : '▼'} ${n}%`;
    }
    case 'flat':
      return '0%';
    case 'new':
      return 'New';
    default:
      return '–';
  }
}

/** Whether a rise is good news (requests), bad news (failures), or neither (spend). */
export type Polarity = 'good' | 'bad' | 'neutral';

export function deltaTone(d: Delta, upIs: Polarity): 'good' | 'bad' | 'neutral' {
  const up = d.kind === 'up' || d.kind === 'new';
  const down = d.kind === 'down';
  if (upIs === 'neutral' || (!up && !down)) return 'neutral';
  if (upIs === 'good') return up ? 'good' : 'bad';
  return up ? 'bad' : 'good';
}

// ── The grid ────────────────────────────────────────────────────────────────

/**
 * The points every chart on Home is drawn on: whole steps ending at now, each
 * keyed by its end (as the gateway keys a bar and the Usage chart draws it)
 * and holding what happened in (end − step, end]. Ending at now, not at the
 * next whole hour, so the last point isn't a part-step that dips.
 */
export interface ActivityGrid {
  endsMs: number[];
  stepMs: number;
  /** now − span: the range starts just after it. */
  fromMs: number;
  nowMs: number;
}

export function activityGrid(range: ActivityRange, nowMs: number): ActivityGrid {
  const stepMs = GRID_STEP_MS[range];
  const fromMs = nowMs - RANGE_MS[range];
  const n = Math.round(RANGE_MS[range] / stepMs);
  return { endsMs: Array.from({ length: n }, (_, i) => fromMs + (i + 1) * stepMs), stepMs, fromMs, nowMs };
}

/** The point a moment falls in, or -1 outside the range. */
function pointOf(g: ActivityGrid, t: number): number {
  if (!(t > g.fromMs && t <= g.nowMs)) return -1;
  return Math.min(g.endsMs.length - 1, Math.ceil((t - g.fromMs) / g.stepMs) - 1);
}

/** Moments counted per point; those outside the range are left out. */
export function countInto(timesMs: number[], g: ActivityGrid): number[] {
  const out = g.endsMs.map(() => 0);
  for (const t of timesMs) {
    const i = pointOf(g, t);
    if (i >= 0) out[i] += 1;
  }
  return out;
}

/**
 * Finer bars (keyed by their end) summed into the point their end falls in:
 * exact to within one bar. A bar that ends after now (the open one) counts at
 * now; one ending at or before the range's start is left out.
 */
export function sumInto(values: number[], endsMs: number[], g: ActivityGrid): number[] {
  const out = g.endsMs.map(() => 0);
  values.forEach((v, k) => {
    const i = pointOf(g, Math.min(endsMs[k], g.nowMs));
    if (i >= 0 && Number.isFinite(v)) out[i] += v;
  });
  return out;
}

/**
 * Per-model per-bar series summed into one series over the window, keyed by
 * each bar's end as the gateway keys them.
 */
export function sumSteps(
  series: Series[],
  w: Pick<UsageWindow, 'fromMs' | 'toMs' | 'barMs'>,
): { values: number[]; endsMs: number[] } {
  const { startsMs, byModel } = stepsByModel(series, w);
  const values = startsMs.map(() => 0);
  for (const data of byModel.values()) data.forEach((v, i) => (values[i] += v));
  return { values, endsMs: startsMs };
}

/**
 * Sandbox spend per point, estimated: each sandbox's running time inside the
 * point (from `started_at`, when billing starts, to `ended_at`, or now while
 * it is live) × its requested CPU and memory × the unit prices. A sandbox is
 * billed at least its request each second, more when it bursts above it, so
 * this is a floor.
 */
export function sandboxSpend(items: Sandbox[], g: ActivityGrid, prices: Pick<UnitPrices, 'cpu' | 'ram'>): number[] {
  const out = g.endsMs.map(() => 0);
  for (const s of items) {
    const start = s.started_at ? Date.parse(s.started_at) : NaN;
    const end = s.ended_at ? Date.parse(s.ended_at) : isLive(s.status) ? g.nowMs : NaN;
    const a = Math.max(start, g.fromMs);
    const b = Math.min(end, g.nowMs);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    const perSecond = (s.resources?.cpu ?? 0) * prices.cpu + ((s.resources?.memory ?? 0) / 1024) * prices.ram;
    if (!(perSecond > 0)) continue;
    g.endsMs.forEach((pEnd, i) => {
      const lo = Math.max(a, pEnd - g.stepMs);
      const hi = Math.min(b, pEnd);
      if (hi > lo) out[i] += ((hi - lo) / 1000) * perSecond;
    });
  }
  return out;
}

export interface Counted {
  /** In the range ending now. */
  total: number;
  /** In the equal window before it; null when the read doesn't reach back that far. */
  previous: number | null;
  /** The read stopped inside the range: `total` is a floor. */
  partial: boolean;
}

/**
 * Timestamps counted into the range ending at `nowMs` and the equal window
 * before it. `coveredFromMs` is the oldest moment the read is complete from
 * (null: everything was read); a window that starts before it is a floor
 * (the range) or unknown (the previous window).
 */
export function countInRange(
  timesMs: number[],
  range: ActivityRange,
  nowMs: number,
  coveredFromMs: number | null = null,
): Counted {
  const span = RANGE_MS[range];
  const from = nowMs - span;
  const prevFrom = from - span;
  let total = 0;
  let previous = 0;
  for (const t of timesMs) {
    if (!Number.isFinite(t)) continue;
    if (t > from && t <= nowMs) total += 1;
    else if (t > prevFrom && t <= from) previous += 1;
  }
  const covered = coveredFromMs ?? -Infinity;
  return { total, previous: covered <= prevFrom ? previous : null, partial: covered > from };
}

/**
 * The oldest moment a newest-first read is complete from: everything, unless
 * it was cut short, then its oldest item.
 */
export function coveredFrom(timesMs: number[], truncated: boolean): number | null {
  if (!truncated) return null;
  const finite = timesMs.filter(Number.isFinite);
  return finite.length ? Math.min(...finite) : Infinity;
}

// ── The three charts ────────────────────────────────────────────────────────

/** Endings a developer can act on; a terminate or a clean exit needs nothing. */
export const ACTIONABLE: ExitKind[] = [
  'oom',
  'memory_reclaimed',
  'timeout',
  'disk_limit',
  'insufficient_balance',
  'failed',
];

/** The most refused egress requests read for Needs attention (newest first). */
export const EGRESS_MAX = 400;

/** What a chart is drawn from: still reading, waiting on the wallet, not to be had, or read. */
export type Source<T> =
  | { kind: 'loading' }
  | { kind: 'signin' }
  | { kind: 'nodata'; why: string }
  | { kind: 'ready'; data: T };

/** Why a chart (or one of its series) has nothing to draw. */
export type NotReady = Exclude<Source<never>, { kind: 'ready' }>;

/** A line: its points on the grid and its figure for the range. */
export interface ActivityLine {
  key: string;
  label: string;
  color: string;
  data: number[];
  total: number;
  /** The figure as shown: "1,936", "12+", "$4.20". */
  value: string;
  /** Null: no comparison. */
  delta: Delta | null;
  upIs: Polarity;
}

/** A figure in the legend that isn't drawn: a total only, or a series that couldn't be read. */
export interface ActivityLabel {
  key: string;
  label: string;
  /** Null while it reads or when it can't be had: `why` says. */
  value: string | null;
  delta: Delta | null;
  upIs: Polarity;
  why?: NotReady;
}

export interface ActivityChart {
  id: 'spend' | 'requests' | 'sandboxes';
  title: string;
  /** Where the chart's title links to for the details. */
  to: string;
  money: boolean;
  endsMs: number[];
  stepMs: number;
  lines: ActivityLine[];
  labels: ActivityLabel[];
  /** The header's figure (spend: the range's total); null when not every part is read. */
  headline: string | null;
  /** Set when there is no line to draw: why. */
  state: NotReady | null;
  /** Honesty under the sub line: "estimate", a floor, a comparison not kept. */
  notes: string[];
}

/** Series colours, in the palette's fixed order: each chart's first line, then its second. */
const FIRST = chartPalette[0];
const SECOND = chartPalette[1];

/** The first of several reads that isn't ready, the least final first (loading, then the wallet, then why). */
function waiting(...parts: Source<unknown>[]): NotReady | null {
  const off = parts.filter((p): p is NotReady => p.kind !== 'ready');
  return off.find((p) => p.kind === 'loading') ?? off.find((p) => p.kind === 'signin') ?? off.find(Boolean) ?? null;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Home's three charts over `range`, on one grid:
 * - Spend: models (GPU units per point × the GPU price) and sandboxes (run
 *   time × size × the CPU and RAM prices, a floor), both an estimate.
 * - Model requests: requests per point; 429s as a total only (they are read
 *   per point only for an opened model on the Usage page).
 * - Sandboxes: started and failed per point.
 * A chart never disappears: it is drawn, still reading, waiting on the
 * wallet, or says why there is nothing.
 */
export function activityCharts(input: {
  range: ActivityRange;
  nowMs: number;
  usage: Source<UsageData>;
  prices: Source<UnitPrices>;
  sandboxes: Source<{ items: Sandbox[]; truncated: boolean }>;
}): { spend: ActivityChart; requests: ActivityChart; sandboxes: ActivityChart } {
  const { range, nowMs, usage, prices, sandboxes } = input;
  const previous = RANGE_PREVIOUS[range];
  const g = activityGrid(range, nowMs);
  const base = { endsMs: g.endsMs, stepMs: g.stepMs, headline: null, state: null };

  // Model usage, once for spend and requests.
  const u = usage.kind === 'ready' ? usage.data : null;
  const tiles = u ? usageTiles(usageRows(u.reads, u.fallbackLimits), u.reads.prev) : null;
  // The meters keep 31 days: the 30 before the last 30 aren't there to compare with.
  const kept = 2 * RANGE_MS[range] <= METRICS_KEPT_MS;

  // Sandboxes, once for spend and the sandbox chart.
  const sb = sandboxes.kind === 'ready' ? sandboxes.data : null;
  const created = sb ? sb.items.map((s) => Date.parse(s.created_at)) : [];
  const covered = sb ? coveredFrom(created, sb.truncated) : null;
  const floorNote = sb ? `Only your latest ${sb.items.length} sandboxes are read.` : '';

  // ── Spend
  const spendLines: ActivityLine[] = [];
  const spendLabels: ActivityLabel[] = [];
  const spendNotes: string[] = [];
  const modelsWait = waiting(usage, prices);
  if (u && tiles && prices.kind === 'ready') {
    const gpu = sumSteps(u.gpuSteps, u.window);
    const total = tiles.gpu.total * prices.data.gpu;
    spendLines.push({
      key: 'models',
      label: 'Inference',
      color: FIRST,
      data: sumInto(gpu.values, gpu.endsMs, g).map((v) => v * prices.data.gpu),
      total,
      value: usd(total),
      delta: null,
      upIs: 'neutral',
    });
  } else
    spendLabels.push({
      key: 'models',
      label: 'Inference',
      value: null,
      delta: null,
      upIs: 'neutral',
      why: modelsWait!,
    });
  const sandboxWait = waiting(sandboxes, prices);
  let spendPartial = false;
  if (sb && prices.kind === 'ready') {
    const data = sandboxSpend(sb.items, g, prices.data);
    const total = sum(data);
    spendPartial = covered != null && covered > g.fromMs;
    spendLines.push({
      key: 'sandboxes',
      label: 'Sandboxes',
      color: SECOND,
      data,
      total,
      value: spendPartial ? `${usd(total)}+` : usd(total),
      delta: null,
      upIs: 'neutral',
    });
    spendNotes.push('Sandboxes at their requested size × run time; bursts above it aren’t counted.');
    if (spendPartial) spendNotes.push(floorNote);
  } else
    spendLabels.push({
      key: 'sandboxes',
      label: 'Sandboxes',
      value: null,
      delta: null,
      upIs: 'neutral',
      why: sandboxWait!,
    });
  const spend: ActivityChart = {
    ...base,
    id: 'spend',
    title: 'Spend',
    to: '/billing',
    money: true,
    lines: spendLines,
    labels: spendLabels,
    headline: spendLines.length === 2 ? `${usd(sum(spendLines.map((l) => l.total)))}${spendPartial ? '+' : ''}` : null,
    state: spendLines.length === 0 ? waiting(usage, sandboxes, prices) : null,
    notes: spendNotes,
  };

  // ── Model requests
  let requests: ActivityChart;
  if (u && tiles) {
    const steps = sumSteps(u.requestSteps, u.window);
    const prevRequests = [...u.reads.prev.requests.values()].reduce((n, v) => n + Math.round(v), 0);
    requests = {
      ...base,
      id: 'requests',
      title: 'Model requests',
      to: '/inference/usage',
      money: false,
      lines: [
        {
          key: 'requests',
          label: 'Requests',
          color: FIRST,
          data: sumInto(steps.values, steps.endsMs, g),
          total: tiles.requests.total,
          value: countWords(tiles.requests.total),
          delta: kept ? delta(tiles.requests.total, prevRequests) : null,
          upIs: 'good',
        },
      ],
      labels: [
        {
          key: 'refused',
          label: 'Rate-limited (429), whole range',
          value: countWords(tiles.refused.total),
          delta: kept ? delta(tiles.refused.total, tiles.refused.prevTotal) : null,
          upIs: 'bad',
        },
      ],
      notes: kept ? [] : [`The ${previous} aren’t kept to compare with.`],
    };
  } else
    requests = {
      ...base,
      id: 'requests',
      title: 'Model requests',
      to: '/inference/usage',
      money: false,
      lines: [],
      labels: [],
      state: usage as NotReady,
      notes: [],
    };

  // ── Sandboxes
  let sandboxChart: ActivityChart;
  if (sb) {
    const ended = sb.items
      .filter((s) => s.exit_kind && ACTIONABLE.includes(s.exit_kind) && s.ended_at)
      .map((s) => Date.parse(s.ended_at!));
    const line = (key: string, label: string, color: string, times: number[], upIs: Polarity): ActivityLine => {
      const c = countInRange(times, range, nowMs, covered);
      return {
        key,
        label,
        color,
        data: countInto(times, g),
        total: c.total,
        value: c.partial ? `${countWords(c.total)}+` : countWords(c.total),
        delta: c.partial ? null : delta(c.total, c.previous),
        upIs,
      };
    };
    const c = countInRange(created, range, nowMs, covered);
    sandboxChart = {
      ...base,
      id: 'sandboxes',
      title: 'Sandboxes',
      to: '/sandboxes/list',
      money: false,
      lines: [line('started', 'Started', FIRST, created, 'neutral'), line('failed', 'Failed', SECOND, ended, 'bad')],
      labels: [],
      notes: c.partial ? [floorNote] : c.previous == null ? [`Not read for the ${previous}.`] : [],
    };
  } else
    sandboxChart = {
      ...base,
      id: 'sandboxes',
      title: 'Sandboxes',
      to: '/sandboxes/list',
      money: false,
      lines: [],
      labels: [],
      state: sandboxes as NotReady,
      notes: [],
    };

  return { spend, requests, sandboxes: sandboxChart };
}

/** The unit prices as a chart source: still reading, or why they can't be had. */
export function pricesSource(part: Part<UnitPrices>): Source<UnitPrices> {
  if (part.kind === 'ready') return { kind: 'ready', data: part.data };
  if (part.kind === 'loading') return { kind: 'loading' };
  return { kind: 'nodata', why: part.message };
}

/** The inference usage read for the charts, from the meter token's state and the read. */
export function usageSource(
  meter: { key: string | null; down: { kind: string; message?: string } | null; noBucket?: boolean; signIn?: unknown },
  usage: UsageState,
): Source<UsageData> {
  if (!meter.key) {
    if (meter.signIn) return { kind: 'signin' };
    if (meter.noBucket) return { kind: 'nodata', why: 'Nothing used yet.' };
    if (meter.down && meter.down.kind !== 'loading')
      return { kind: 'nodata', why: meter.down.message ?? 'Usage isn’t available.' };
    return { kind: 'loading' };
  }
  switch (usage.kind) {
    case 'ready':
      return { kind: 'ready', data: usage.data };
    case 'unavailable':
      return { kind: 'nodata', why: 'Usage isn’t available on this network yet.' };
    case 'error':
      return { kind: 'nodata', why: usage.message };
    default:
      return { kind: 'loading' };
  }
}

/** A compute-gateway read for the charts, from the provider's status and the poll. */
export function computeSource<T>(status: string, polled: { data: T | undefined; error: string | null }): Source<T> {
  if (status === 'needs-signing') return { kind: 'signin' };
  if (status === 'not-configured') return { kind: 'nodata', why: 'Sandboxes aren’t available on this network yet.' };
  if (status === 'no-bucket') return { kind: 'nodata', why: 'Nothing used yet.' };
  if (status === 'buckets-error' || status === 'token-error')
    return { kind: 'nodata', why: 'Couldn’t read your sandboxes.' };
  if (polled.data !== undefined) return { kind: 'ready', data: polled.data };
  if (polled.error) return { kind: 'nodata', why: 'Couldn’t read your sandboxes.' };
  return { kind: 'loading' };
}

/** A whole count, compact past ten thousand: "7", "1,204", "12.3k", "4.1M". */
export function countWords(v: number): string {
  if (!Number.isFinite(v)) return '–';
  const r = Math.round(v);
  if (Math.abs(r) < 10_000) return r.toLocaleString('en-US');
  if (Math.abs(r) < 1e6) return `${(r / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `${(r / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
}
