/**
 * The arithmetic behind Home's Activity tiles, apart from React: the range
 * switch, counting timestamps into the range and the equal window before it,
 * bars per hour or day, and the change between the two. Pure.
 */
import { usd } from '~/billing/format';
import { METRICS_KEPT_MS } from '~/billing/usage';
import type { EgressEntry, ExitKind, Sandbox } from '~/compute/types';
import type { Series } from '~/inference/metricsApi';
import { stepsByModel, usageRows, usageTiles, type UsageWindow } from '~/inference/usageMath';
import type { UsageData, UsageState } from '~/inference/usageReads';

export type ActivityRange = '24h' | '7d' | '30d';

export const ACTIVITY_RANGES: ActivityRange[] = ['24h', '7d', '30d'];
export const DEFAULT_RANGE: ActivityRange = '7d';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const RANGE_MS: Record<ActivityRange, number> = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY };
/** One bar per hour over a day, one per day over a week or a month. */
export const RANGE_STEP_MS: Record<ActivityRange, number> = { '24h': HOUR, '7d': DAY, '30d': DAY };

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

export interface Counted {
  /** In the range ending now. */
  total: number;
  /** In the equal window before it; null when the read doesn't reach back that far. */
  previous: number | null;
  /** The range in bars, oldest first: per hour (24h) or per day. */
  bars: number[];
  /** Each bar's start. */
  barStartsMs: number[];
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
  const step = RANGE_STEP_MS[range];
  const from = nowMs - span;
  const prevFrom = from - span;
  const n = Math.round(span / step);
  const barStartsMs = Array.from({ length: n }, (_, i) => from + i * step);
  const bars = barStartsMs.map(() => 0);
  let total = 0;
  let previous = 0;
  for (const t of timesMs) {
    if (!Number.isFinite(t)) continue;
    if (t > from && t <= nowMs) {
      total += 1;
      bars[Math.min(n - 1, Math.floor((t - from) / step))] += 1;
    } else if (t > prevFrom && t <= from) previous += 1;
  }
  const covered = coveredFromMs ?? -Infinity;
  return {
    total,
    previous: covered <= prevFrom ? previous : null,
    bars,
    barStartsMs,
    partial: covered > from,
  };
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

/**
 * Per-model per-bar series summed into one series over the window. The
 * gateway keys a bar by its end; `barStartsMs` are the starts.
 */
export function sumSteps(
  series: Series[],
  w: Pick<UsageWindow, 'fromMs' | 'toMs' | 'barMs'>,
): { values: number[]; barStartsMs: number[] } {
  const { startsMs, byModel } = stepsByModel(series, w);
  const values = startsMs.map(() => 0);
  for (const data of byModel.values()) data.forEach((v, i) => (values[i] += v));
  return { values, barStartsMs: startsMs.map((t) => t - w.barMs) };
}

/** A tile's small chart: one series, bars oldest first. */
export interface TileChart {
  values: number[];
  barStartsMs: number[];
  stepMs: number;
  kind: 'line' | 'bar';
  money?: boolean;
  /** What the chart covers when it isn't what the value is ("Models, last 7 days"). */
  caption?: string;
}

export type TileBody =
  | { kind: 'loading' }
  | { kind: 'signin' }
  | { kind: 'nodata'; why: string }
  | {
      kind: 'ready';
      value: string;
      /** Null: no comparison (not read, or the value isn't for the range). */
      delta: Delta | null;
      upIs: Polarity;
      /** Beside the change: "vs previous 7 days", "This month, estimate". */
      note: string;
      chart: TileChart | null;
    };

export interface ActivityTile {
  id: string;
  label: string;
  /** Where the tile's label links to for the details. */
  to: string;
  body: TileBody;
}

/** Endings a developer can act on; a terminate or a clean exit needs nothing. */
export const ACTIONABLE: ExitKind[] = [
  'oom',
  'memory_reclaimed',
  'timeout',
  'disk_limit',
  'insufficient_balance',
  'failed',
];

/** The most refused egress requests read for the tile (newest first). */
export const EGRESS_MAX = 400;

const notReady = <T>(s: Source<T>): TileBody | null => (s.kind === 'ready' ? null : s);

/** "vs previous 7 days", or why there is no comparison. */
function compareNote(c: Counted, previous: string, readNote: string): string {
  if (c.partial) return readNote;
  if (c.previous == null) return `Not read for the ${previous}`;
  return `vs ${previous}`;
}

function countTile(c: Counted, range: ActivityRange, upIs: Polarity, readNote: string, previous: string): TileBody {
  return {
    kind: 'ready',
    value: c.partial ? `${countWords(c.total)}+` : countWords(c.total),
    delta: c.partial ? null : delta(c.total, c.previous),
    upIs,
    note: compareNote(c, previous, readNote),
    chart: { values: c.bars, barStartsMs: c.barStartsMs, stepMs: RANGE_STEP_MS[range], kind: 'bar' },
  };
}

/**
 * Home's Activity tiles for `range`: two wide (model requests, spend) and a
 * row of small ones (429s, sandboxes started and failed, blocked egress).
 * Each is either read, still reading, waiting on the wallet, or "No data" with
 * why; a tile never moves or disappears.
 */
export function activityTiles(input: {
  range: ActivityRange;
  nowMs: number;
  usage: Source<UsageData>;
  /** This month's spend in dollars, inference and sandboxes. */
  spend: Source<number>;
  /** The GPU unit price, for the model-spend chart; null while unknown. */
  gpuPrice: number | null;
  sandboxes: Source<{ items: Sandbox[]; truncated: boolean }>;
  /** Refused egress since the day before yesterday, newest first. */
  egress: Source<{ items: EgressEntry[]; truncated: boolean }>;
}): { wide: ActivityTile[]; small: ActivityTile[] } {
  const { range, nowMs, usage, spend, gpuPrice, sandboxes, egress } = input;
  const previous = RANGE_PREVIOUS[range];

  let requests: TileBody;
  let refused: TileBody;
  let modelSpend: TileChart | null = null;
  if (usage.kind === 'ready') {
    const u = usage.data;
    const t = usageTiles(usageRows(u.reads, u.fallbackLimits), u.reads.prev);
    const prevRequests = [...u.reads.prev.requests.values()].reduce((n, v) => n + Math.round(v), 0);
    const steps = sumSteps(u.requestSteps, u.window);
    // The meters keep 31 days: the 30 before the last 30 aren't there to compare with.
    const kept = 2 * RANGE_MS[range] <= METRICS_KEPT_MS;
    const note = kept ? `vs ${previous}` : `The ${previous} aren’t kept`;
    requests = {
      kind: 'ready',
      value: countWords(t.requests.total),
      delta: kept ? delta(t.requests.total, prevRequests) : null,
      upIs: 'good',
      note,
      chart: { ...steps, stepMs: u.window.barMs, kind: 'line' },
    };
    refused = {
      kind: 'ready',
      value: countWords(t.refused.total),
      delta: kept ? delta(t.refused.total, t.refused.prevTotal) : null,
      upIs: 'bad',
      note,
      // Refusals per bar are read only for an opened model on the Usage page.
      chart: null,
    };
    if (gpuPrice != null) {
      const gpu = sumSteps(u.gpuSteps, u.window);
      modelSpend = {
        values: gpu.values.map((v) => v * gpuPrice),
        barStartsMs: gpu.barStartsMs,
        stepMs: u.window.barMs,
        kind: 'line',
        money: true,
        caption: `Models, ${RANGE_LABEL[range].toLowerCase()}`,
      };
    }
  } else {
    requests = notReady(usage)!;
    refused = requests;
  }

  const spendBody: TileBody =
    spend.kind === 'ready'
      ? {
          kind: 'ready',
          value: usd(spend.data),
          delta: null,
          upIs: 'neutral',
          note: 'This month, estimate',
          chart: modelSpend,
        }
      : spend;

  let started: TileBody;
  let failed: TileBody;
  if (sandboxes.kind === 'ready') {
    const { items, truncated } = sandboxes.data;
    const created = items.map((s) => Date.parse(s.created_at));
    const covered = coveredFrom(created, truncated);
    const readNote = `Only your latest ${items.length} sandboxes are read`;
    started = countTile(countInRange(created, range, nowMs, covered), range, 'neutral', readNote, previous);
    const ended = items
      .filter((s) => s.exit_kind && ACTIONABLE.includes(s.exit_kind) && s.ended_at)
      .map((s) => Date.parse(s.ended_at!));
    failed = countTile(countInRange(ended, range, nowMs, covered), range, 'bad', readNote, previous);
  } else {
    started = notReady(sandboxes)!;
    failed = started;
  }

  let blocked: TileBody;
  if (egress.kind === 'ready') {
    const { items, truncated } = egress.data;
    const times = items.filter((e) => e.decision === 'denied').map((e) => Date.parse(e.ts));
    // The log is read for the last two days only, whatever the range: the tile says so.
    const c = countInRange(times, '24h', nowMs, coveredFrom(times, truncated));
    const body = countTile(c, '24h', 'bad', `Only the latest ${EGRESS_MAX} are read`, RANGE_PREVIOUS['24h']);
    blocked = range === '24h' || body.kind !== 'ready' ? body : { ...body, note: `Last 24 hours · ${body.note}` };
  } else blocked = notReady(egress)!;

  return {
    wide: [
      { id: 'requests', label: 'Model requests', to: '/inference/usage', body: requests },
      { id: 'spend', label: 'Spend', to: '/billing', body: spendBody },
    ],
    small: [
      { id: 'refused', label: 'Rate-limited (429)', to: '/inference/usage', body: refused },
      { id: 'started', label: 'Sandboxes started', to: '/sandboxes/list', body: started },
      { id: 'failed', label: 'Sandboxes failed', to: '/sandboxes/list', body: failed },
      { id: 'egress', label: 'Blocked egress', to: '/sandboxes', body: blocked },
    ],
  };
}

/** What a tile is drawn from: still reading, waiting on the wallet, not to be had, or read. */
export type Source<T> =
  | { kind: 'loading' }
  | { kind: 'signin' }
  | { kind: 'nodata'; why: string }
  | { kind: 'ready'; data: T };

/** The inference usage read for the tiles, from the meter token's state and the read. */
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

/** A compute-gateway read for the tiles, from the provider's status and the poll. */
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

const barClock = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** A bar for a tooltip: "Dec 14, 13:00 – Dec 14, 14:00" (bars end at now, not at midnight). */
export function barTime(startMs: number, stepMs: number): string {
  return `${barClock.format(startMs)} – ${barClock.format(startMs + stepMs)}`;
}
