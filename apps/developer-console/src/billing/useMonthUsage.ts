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
  monthRead,
  monthSpan,
  priceInference,
  sandboxTotals,
  type InferenceUsage,
  type Pricing,
  type SandboxUsage,
} from './usage';

/** How often the open month is read again. */
export const LIVE_MS = 30_000;
/** Usage records read for the sandbox totals, at most. */
const RECORDS_MAX = 5000;

export type Part<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T; at: number }
  /** The gateway doesn't serve this here (not configured, no bucket). */
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; message: string; detail?: string };

/** Per-model use as the meters read it, before pricing (prices may arrive later). */
interface Meters {
  input: Map<string, number>;
  output: Map<string, number>;
}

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
 */
export function useMonthInference(
  month: string,
  live: boolean,
  meter: { key: string | null; down: Part<never> | null; onAuthError: () => void },
  pricing: Map<string, Pricing | undefined>,
): Part<InferenceUsage> {
  const [state, setState] = useState<{ tag: string; value: Part<Meters> } | null>(null);
  const [tick, setTick] = useState(0);
  const authRef = useRef(meter.onAuthError);
  authRef.current = meter.onAuthError;
  const { key } = meter;
  const tag = `${key}|${month}`;

  useEffect(() => {
    if (!live) return undefined;
    const t = window.setInterval(() => setTick((n) => n + 1), LIVE_MS);
    return () => window.clearInterval(t);
  }, [live]);

  useEffect(() => {
    const read = key ? monthRead(month, Date.now()) : null;
    if (!key || !read) return undefined;
    const ctl = new AbortController();
    const q = (direction: string) =>
      queryMetrics(
        key,
        {
          metric: 'inference_gateway_usage_total',
          stat: 'increase',
          at: new Date(read.at),
          window: secondsWindow(read.windowMs),
          groupBy: 'model',
          labels: { direction },
        },
        ctl.signal,
      );
    Promise.all([q('input'), q('output')]).then(
      ([input, output]) => {
        if (ctl.signal.aborted) return;
        setState({
          tag,
          value: { kind: 'ready', data: { input: byLabel(input), output: byLabel(output) }, at: Date.now() },
        });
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
  }, [key, month, tag, tick]);

  return useMemo(() => {
    if (!key) return meter.down ?? { kind: 'loading' };
    if (!monthRead(month, Date.now())) return { kind: 'unavailable', message: 'This month hasn’t started.' };
    if (!state || state.tag !== tag) return { kind: 'loading' };
    if (state.value.kind !== 'ready') return state.value;
    const { input, output } = state.value.data;
    return { kind: 'ready', data: priceInference(input, output, pricing), at: state.value.at };
  }, [key, meter.down, month, state, tag, pricing]);
}

/**
 * Sandbox records since the oldest month the page shows, read every LIVE_MS,
 * summed per month on demand.
 */
export function useSandboxMonths(oldestMonth: string | null): (month: string) => Part<SandboxUsage> {
  const compute = useCompute();
  const since = oldestMonth ? new Date(monthSpan(oldestMonth).start).toISOString() : undefined;
  const polled = useUsageRecords({ since }, RECORDS_MAX, LIVE_MS);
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
