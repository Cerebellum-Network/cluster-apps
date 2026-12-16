/**
 * The Billing page's live "Used": each month's inference (GPU units, with
 * tokens as the label) read from the inference gateway's meters, and its
 * sandboxes (CPU and RAM as billed) from the compute gateway's usage records,
 * both priced at the cluster's unit prices from payment-service's /v1/prices,
 * as the chain charges. The meters and records are read with the console's
 * COMPUTE token for the compute bucket (picked on the Sandboxes and Agents
 * pages, else the wallet's first; see computeBucket.ts). The arithmetic is in
 * usage.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { useCompute } from '~/compute/ComputeProvider';
import { useUsageRecords } from '~/compute/hooks';
import { GatewayError, nameOf, queryMetrics } from '~/inference/metricsApi';
import type { ModelCard } from '~/inference/model';
import { byLabel, secondsWindow } from '~/inference/usageMath';
import { isAuthError, metricsNotConfigured } from '~/inference/usageReads';
import { useUsageKey } from '~/inference/useUsage';
import type { Prices } from './api';
import type { Loadable } from './useBilling';
import {
  monthOf,
  monthRead,
  monthSpan,
  priceInference,
  priceSandboxes,
  sandboxTotals,
  unitPrices,
  type InferenceMeters,
  type InferenceUsage,
  type Pricing,
  type SandboxUsage,
  type UnitPrices,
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
interface Meters extends InferenceMeters {
  /** Where the read starts when the meters no longer keep the month's start. */
  from: number | null;
}

/** The unit prices as a part: a dash while they load, and why when they can't be had. */
export function pricesPart(prices: Loadable<Prices | null>): Part<UnitPrices> {
  if (prices.error) return { kind: 'error', message: 'Couldn’t read the network’s prices.', detail: prices.error };
  if (!prices.settled) return { kind: 'loading' };
  if (!prices.data) return { kind: 'unavailable', message: 'The network’s prices aren’t available yet.' };
  const p = unitPrices(prices.data);
  return p
    ? { kind: 'ready', data: p, at: Date.parse(prices.data.read_at) || Date.now() }
    : { kind: 'error', message: 'The network’s prices couldn’t be read.', detail: JSON.stringify(prices.data) };
}

/** A part priced with another: not ready until both are. */
function withPrices<T, R>(part: Part<T>, prices: Part<UnitPrices>, price: (t: T, p: UnitPrices) => R): Part<R> {
  if (part.kind !== 'ready') return part;
  if (prices.kind !== 'ready') return prices;
  return { kind: 'ready', data: price(part.data, prices.data), at: part.at };
}

const shortDay = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Why the sandbox usage couldn't be read, as the Sandboxes row says it. */
export const sandboxReadNote = (error: string) =>
  /\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(error)
    ? 'Couldn’t read sandbox usage: no access. Counted as $0.'
    : 'Couldn’t read sandbox usage. Counted as $0.';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Manifest pricing (its unit names the label) by the model's name as the meters label it ("bucket/name/version" → name), and by its shown name. */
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
export interface MeterKey {
  key: string | null;
  down: Part<never> | null;
  /** The wallet has no bucket yet: nothing can have been used, so it is $0, not "not on this network". */
  noBucket?: boolean;
  /** Set when the token needs the wallet to sign (it would ask for the passkey): call it from a click. */
  signIn?: () => void;
  onAuthError: () => void;
}

export function useMeterKey(): MeterKey {
  const compute = useCompute();
  const { state, onAuthError, retry } = useUsageKey(compute.status === 'not-configured' ? null : compute.bucketId);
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
      noBucket: true,
      onAuthError,
    };
  if (compute.status === 'buckets-error')
    return {
      key: null,
      down: { kind: 'error', message: 'Couldn’t read your buckets.', detail: compute.error?.detail },
      onAuthError,
    };
  if (state.kind === 'ready') return { key: state.key, down: null, onAuthError };
  if (state.kind === 'needs-signing')
    return {
      key: null,
      down: { kind: 'unavailable', message: 'Press Continue to read your usage.' },
      onAuthError,
      signIn: retry,
    };
  if (state.kind === 'error')
    return { key: null, down: { kind: 'error', message: state.message, detail: state.detail }, onAuthError };
  return { key: null, down: { kind: 'loading' }, onAuthError };
}

/**
 * A month's inference at the GPU price. The open month (`live`) is read again
 * every LIVE_MS; a past month once. Keeps the last answer on screen while it
 * reads. Three reads: GPU units (the dollars), and tokens in and out (the label).
 */
export function useMonthInference(
  month: string,
  live: boolean,
  meter: MeterKey,
  manifests: Map<string, Pricing | undefined>,
  prices: Part<UnitPrices>,
): Part<InferenceUsage & { from: string | null }> {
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
    if (!key || read?.kind !== 'read') return undefined;
    const ctl = new AbortController();
    const q = (metric: 'inference_gateway_usage_total' | 'inference_gateway_gpu_units_total', direction?: string) =>
      queryMetrics(
        key,
        {
          metric,
          stat: 'increase',
          at: new Date(read.at),
          window: secondsWindow(read.windowMs),
          groupBy: 'model',
          labels: direction ? { direction } : undefined,
        },
        ctl.signal,
      ).then(byLabel, (e: unknown) => {
        // A gateway that doesn't serve one meter (older allow-list, 400/404) leaves it empty rather
        // than blanking the month: the others still price and label what was used.
        if (e instanceof GatewayError && (e.status === 400 || e.status === 404)) return new Map<string, number>();
        throw e;
      });
    Promise.all([
      q('inference_gateway_usage_total', 'input'),
      q('inference_gateway_usage_total', 'output'),
      q('inference_gateway_gpu_units_total'),
    ]).then(
      ([input, output, gpu]) => {
        if (ctl.signal.aborted) return;
        setState({ tag, value: { kind: 'ready', data: { input, output, gpu, from: read.from }, at: Date.now() } });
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

  return useMemo((): Part<InferenceUsage & { from: string | null }> => {
    const read = monthRead(month, Date.now());
    if (read.kind === 'future') return { kind: 'unavailable', message: 'This month hasn’t started.' };
    // The meters keep METRICS_KEPT_MS: say so rather than show $0.
    if (read.kind === 'expired') return { kind: 'unavailable', message: 'Usage older than 31 days isn’t kept.' };
    if (meter.noBucket) return { kind: 'ready', data: { models: [], gpuUnits: 0, usd: 0, from: null }, at: Date.now() };
    if (!key) return meter.down ?? { kind: 'loading' };
    if (!state || state.tag !== tag) return { kind: 'loading' };
    return withPrices(state.value, prices, ({ from, ...meters }, p) => ({
      ...priceInference(meters, manifests, p),
      from: from == null ? null : shortDay(from),
    }));
  }, [key, meter.down, meter.noBucket, month, state, tag, manifests, prices]);
}

export type PricedSandboxes = SandboxUsage & ReturnType<typeof priceSandboxes>;

/**
 * Sandbox totals per month: the open month's records read every LIVE_MS, the
 * past months' read once (since the oldest month the page shows), so the live
 * read doesn't grow with the history.
 */
export function useSandboxMonths(
  oldestMonth: string | null,
  prices: Part<UnitPrices>,
): (month: string) => Part<PricedSandboxes> {
  const compute = useCompute();
  const current = monthOf(Date.now());
  const liveSince = new Date(monthSpan(current).start).toISOString();
  const pastSince =
    oldestMonth && oldestMonth < current ? new Date(monthSpan(oldestMonth).start).toISOString() : undefined;
  const live = useUsageRecords({ since: liveSince }, RECORDS_LIVE_MAX, LIVE_MS);
  // Read once: a past month's records don't change. With no past month this is one unused read.
  const past = useUsageRecords({ since: pastSince ?? liveSince }, RECORDS_PAST_MAX, null);
  const totals = (month: string): Part<SandboxUsage> => {
    if (compute.status === 'not-configured')
      return { kind: 'unavailable', message: 'Sandboxes aren’t available on this network yet.' };
    if (compute.status === 'no-bucket')
      return { kind: 'ready', data: { cpuSeconds: 0, ramGibSeconds: 0, partial: false }, at: Date.now() };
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
    if (polled.error) return { kind: 'error', message: sandboxReadNote(polled.error), detail: polled.error };
    return { kind: 'loading' };
  };
  return (month) => withPrices(totals(month), prices, (t, p) => ({ ...t, ...priceSandboxes(t, p) }));
}
