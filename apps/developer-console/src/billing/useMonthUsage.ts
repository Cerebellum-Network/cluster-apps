/**
 * The Billing page's live "Used": each month's inference read from the
 * inference gateway's meters and priced with the models' manifests, and its
 * sandboxes from the compute gateway's usage records. Both are read with the
 * console's COMPUTE token for the wallet's first bucket (the one Inference and
 * Sandboxes bill to), shared with those pages. The arithmetic is in usage.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { useCompute } from '~/compute/ComputeProvider';
import { useUsageRecords } from '~/compute/hooks';
import { nameOf, queryMetrics } from '~/inference/metricsApi';
import type { ModelCard } from '~/inference/model';
import { byLabel, secondsWindow } from '~/inference/usageMath';
import { isAuthError, metricsNotConfigured } from '~/inference/usageReads';
import { useUsageKey } from '~/inference/useUsage';
import {
  monthOf,
  monthRead,
  monthSpan,
  priceInference,
  pricedUnits,
  sandboxTotals,
  type DirectionMeters,
  type InferenceUsage,
  type Pricing,
  type SandboxUsage,
} from './usage';

/** How often the open month is read again. */
export const LIVE_MS = 30_000;
/** Usage records read for the open month's sandboxes, at most, every LIVE_MS. */
const RECORDS_LIVE_MAX = 2000;
/** Usage records read once for the past months' sandboxes, at most. */
const RECORDS_PAST_MAX = 5000;

export type Part<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T; at: number }
  /** The gateway doesn't serve this here (not configured, no bucket). */
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; message: string; detail?: string };

/** Per-model use as the meters read it, before pricing (prices may arrive later). */
interface Meters {
  input: DirectionMeters;
  output: DirectionMeters;
  /** Where the read starts when the meters no longer keep the month's start. */
  from: number | null;
}

const shortDay = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Prices by the model's name as the meters label it ("bucket/name/version" → name), and by its shown name. */
export function pricingByModel(cards: ModelCard[]): Map<string, Pricing | undefined> {
  const out = new Map<string, Pricing | undefined>();
  for (const c of cards) {
    const p = c.pricing ?? undefined;
    out.set(nameOf(c.id), p);
    if (!out.has(c.name)) out.set(c.name, p);
  }
  return out;
}

/** The COMPUTE token the meters are read with, or why there is none. */
export function useMeterKey(): { key: string | null; down: Part<never> | null; onAuthError: () => void } {
  const compute = useCompute();
  const { state, onAuthError } = useUsageKey(compute.status === 'not-configured' ? null : compute.bucketId);
  if (compute.status === 'not-configured')
    return {
      key: null,
      down: { kind: 'unavailable', message: 'Usage isn’t available on this network yet.' },
      onAuthError,
    };
  if (compute.status === 'no-bucket')
    return {
      key: null,
      down: { kind: 'unavailable', message: 'Nothing used yet: you have no bucket to bill.' },
      onAuthError,
    };
  if (compute.status === 'buckets-error')
    return {
      key: null,
      down: { kind: 'error', message: 'Couldn’t read your buckets.', detail: compute.error?.detail },
      onAuthError,
    };
  if (state.kind === 'ready') return { key: state.key, down: null, onAuthError };
  if (state.kind === 'error')
    return { key: null, down: { kind: 'error', message: state.message, detail: state.detail }, onAuthError };
  return { key: null, down: { kind: 'loading' }, onAuthError };
}

/**
 * A month's inference, priced. The open month (`live`) is read again every
 * LIVE_MS; a past month once. Keeps the last answer on screen while it reads.
 *
 * Per direction it reads the meters over every unit, and once per unit the
 * priced models' manifests name, so each model is priced only on its use in
 * its own unit (usage.ts, priceInference).
 */
export function useMonthInference(
  month: string,
  live: boolean,
  meter: { key: string | null; down: Part<never> | null; onAuthError: () => void },
  pricing: Map<string, Pricing | undefined>,
): Part<InferenceUsage & { from: string | null }> {
  const [state, setState] = useState<{ tag: string; value: Part<Meters> } | null>(null);
  const [tick, setTick] = useState(0);
  const authRef = useRef(meter.onAuthError);
  authRef.current = meter.onAuthError;
  const { key } = meter;
  const units = useMemo(() => pricedUnits(pricing).join(','), [pricing]);
  const tag = `${key}|${month}|${units}`;

  useEffect(() => {
    if (!live) return undefined;
    const t = window.setInterval(() => setTick((n) => n + 1), LIVE_MS);
    return () => window.clearInterval(t);
  }, [live]);

  useEffect(() => {
    const read = key ? monthRead(month, Date.now()) : null;
    if (!key || read?.kind !== 'read') return undefined;
    const ctl = new AbortController();
    const q = (direction: string, unit?: string) =>
      queryMetrics(
        key,
        {
          metric: 'inference_gateway_usage_total',
          stat: 'increase',
          at: new Date(read.at),
          window: secondsWindow(read.windowMs),
          groupBy: 'model',
          labels: unit ? { direction, unit } : { direction },
        },
        ctl.signal,
      ).then(byLabel);
    const unitList = units ? units.split(',') : [];
    const direction = async (d: string): Promise<DirectionMeters> => {
      const [all, ...each] = await Promise.all([q(d), ...unitList.map((u) => q(d, u))]);
      return { all, byUnit: new Map(unitList.map((u, n) => [u, each[n]])) };
    };
    Promise.all([direction('input'), direction('output')]).then(
      ([input, output]) => {
        if (ctl.signal.aborted) return;
        setState({ tag, value: { kind: 'ready', data: { input, output, from: read.from }, at: Date.now() } });
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        if (isAuthError(e)) {
          authRef.current();
          return;
        }
        setState((s) =>
          // A live re-read that fails keeps the last figure; the first read shows why.
          s && s.tag === tag && s.value.kind === 'ready'
            ? s
            : {
                tag,
                value: metricsNotConfigured(e)
                  ? { kind: 'unavailable', message: 'Usage isn’t available on this network yet.' }
                  : { kind: 'error', message: 'Couldn’t read your usage.', detail: messageOf(e) },
              },
        );
      },
    );
    return () => ctl.abort();
  }, [key, month, tag, tick, units]);

  return useMemo(() => {
    const read = monthRead(month, Date.now());
    if (read.kind === 'future') return { kind: 'unavailable', message: 'This month hasn’t started.' };
    // The meters keep METRICS_KEPT_MS: say so rather than show $0.
    if (read.kind === 'expired') return { kind: 'unavailable', message: 'Usage older than 31 days isn’t kept.' };
    if (!key) return meter.down ?? { kind: 'loading' };
    if (!state || state.tag !== tag) return { kind: 'loading' };
    if (state.value.kind !== 'ready') return state.value;
    const { input, output, from } = state.value.data;
    return {
      kind: 'ready',
      data: { ...priceInference(input, output, pricing), from: from == null ? null : shortDay(from) },
      at: state.value.at,
    };
  }, [key, meter.down, month, state, tag, pricing]);
}

/**
 * Sandbox totals per month: the open month's records read every LIVE_MS, the
 * past months' read once (since the oldest month the page shows), so the live
 * read doesn't grow with the history.
 */
export function useSandboxMonths(oldestMonth: string | null): (month: string) => Part<SandboxUsage> {
  const compute = useCompute();
  const current = monthOf(Date.now());
  const liveSince = new Date(monthSpan(current).start).toISOString();
  const pastSince =
    oldestMonth && oldestMonth < current ? new Date(monthSpan(oldestMonth).start).toISOString() : undefined;
  const live = useUsageRecords({ since: liveSince }, RECORDS_LIVE_MAX, LIVE_MS);
  // Read once: a past month's records don't change. With no past month this is one unused read.
  const past = useUsageRecords({ since: pastSince ?? liveSince }, RECORDS_PAST_MAX, null);
  return (month: string): Part<SandboxUsage> => {
    if (compute.status === 'not-configured')
      return { kind: 'unavailable', message: 'Sandboxes aren’t available on this network yet.' };
    if (compute.status === 'no-bucket')
      return { kind: 'ready', data: { cpuHours: 0, ramGibHours: 0, partial: false }, at: Date.now() };
    if (compute.status === 'buckets-error' || compute.status === 'token-error')
      return {
        kind: 'error',
        message: compute.error?.message ?? 'Couldn’t read your sandboxes.',
        detail: compute.error?.detail,
      };
    const polled = month >= current ? live : past;
    if (polled.data)
      return {
        kind: 'ready',
        data: sandboxTotals(polled.data.items, month, polled.data.truncated),
        at: polled.at ?? Date.now(),
      };
    if (polled.error) return { kind: 'error', message: 'Couldn’t read your sandboxes.', detail: polled.error };
    return { kind: 'loading' };
  };
}
