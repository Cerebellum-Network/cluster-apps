/**
 * What a month was used, live, for the Billing page: the gateways' own meters
 * times the prices. Kept free of React so the rules are tested on their own.
 *
 * - Inference: the inference gateway's `inference_gateway_usage_total`, one
 *   instant `increase` over the month per direction, `sum by (model)`, times
 *   the model's manifest price (per unit, in and out). `cached` is part of
 *   `input`, so it is not counted again. Only use metered in the manifest's
 *   own unit is priced; use in any other unit is shown as having no price.
 *   The gateway's meters keep METRICS_KEPT_MS: an older month can't be read.
 * - Sandboxes: the compute gateway's usage records whose period started in the
 *   month, CPU and memory as billed. There is no sandbox price list yet, so
 *   they are amounts, not money, and stay out of the dollar total.
 *
 * This is an estimate: what the balance is charged is the service's figure
 * (statements' Charged), and it moves once a charge period.
 */
import type { UsageRecord } from '~/compute/types';
import type { ModelManifest } from '~/inference/gateway';
import { compact } from './format';

export type Pricing = NonNullable<ModelManifest['pricing']>;

/** One model's month. */
export interface ModelUsage {
  model: string;
  /** The manifest's unit ("token", "second", …); "unit" when it names none. */
  unit: string;
  /** In `unit` (every unit when the model has no price). */
  input: number;
  output: number;
  /** Use metered in a unit other than the manifest's: not priced. */
  otherUnits: number;
  /** Null when none of the use has a price, so the page says so instead of $0. */
  usd: number | null;
}

export interface InferenceUsage {
  models: ModelUsage[];
  /** The priced models' sum. */
  usd: number;
  /** Models used with no price: their use is not in `usd`. */
  unpriced: string[];
}

/** The month as `YYYY-MM` (UTC, as the statements count months). */
export const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);

/** [start, end) of a `YYYY-MM` month, UTC, in ms. */
export function monthSpan(month: string): { start: number; end: number } {
  const [y, m] = month.split('-').map(Number);
  return { start: Date.UTC(y, m - 1, 1), end: Date.UTC(y, m, 1) };
}

/**
 * How far back the inference gateway's meters reach: its MetricsMaxWindow,
 * 744 h, set to the operator tenant's useful retention.
 */
export const METRICS_KEPT_MS = 744 * 3_600_000;

/**
 * What to ask the gateway for a month: the read's time (the month's end, or
 * now for the open month) and how far back it looks (to the month's start, or
 * to the oldest kept use, then `from` says where it starts).
 *
 * - `future`: the month hasn't started.
 * - `expired`: all of it is older than the meters keep.
 */
export type MonthRead =
  | { kind: 'future' }
  | { kind: 'expired' }
  | { kind: 'read'; at: number; windowMs: number; from: number | null };

export function monthRead(month: string, now: number): MonthRead {
  const { start, end } = monthSpan(month);
  if (now <= start) return { kind: 'future' };
  const kept = now - METRICS_KEPT_MS;
  if (end <= kept) return { kind: 'expired' };
  const at = Math.min(now, end);
  const from = Math.max(start, kept);
  return { kind: 'read', at, windowMs: at - from, from: from > start ? from : null };
}

/**
 * A model's cost: input × the input price, output × the output price. A
 * manifest with one price prices every unit with it.
 */
export function costOf(input: number, output: number, p: Pricing | undefined): number | null {
  if (!p || (p.inputCost == null && p.outputCost == null)) return null;
  if (p.inputCost != null && p.outputCost != null) return input * p.inputCost + output * p.outputCost;
  return (input + output) * (p.inputCost ?? p.outputCost ?? 0);
}

/**
 * The meters for one direction: per model over every unit (`all`), and per
 * model metered in each unit asked for (`byUnit`, keyed by the unit label).
 */
export interface DirectionMeters {
  all: Map<string, number>;
  byUnit: Map<string, Map<string, number>>;
}

/**
 * The meters' unit label a manifest prices in: the gateway labels use with
 * the model's pricing unit, lower-cased, and "unknown" when there is none.
 */
export const meterUnit = (p: Pricing | undefined): string => p?.unit?.trim().toLowerCase() || 'unknown';

/** The units to read the meters in: one per unit the priced models' manifests name. */
export function pricedUnits(pricing: Map<string, Pricing | undefined>): string[] {
  const units = new Set<string>();
  for (const p of pricing.values()) if (costOf(0, 0, p) != null) units.add(meterUnit(p));
  return [...units].sort();
}

/** Meters' sums differ by float rounding only below this share. */
const SAME = 1e-9;

/**
 * Per-model use (by direction and unit) and prices → the month's inference
 * rows, dearest first, then by name. A model is priced only on its use in its
 * manifest's unit; use in another unit has no price and names the model in
 * `unpriced`, as a model with no price at all does.
 */
export function priceInference(
  input: DirectionMeters,
  output: DirectionMeters,
  pricing: Map<string, Pricing | undefined>,
): InferenceUsage {
  const names = new Set([...input.all.keys(), ...output.all.keys()]);
  const models: ModelUsage[] = [...names].map((model) => {
    const p = pricing.get(model);
    const iAll = input.all.get(model) ?? 0;
    const oAll = output.all.get(model) ?? 0;
    if (costOf(0, 0, p) == null)
      return { model, unit: p?.unit || 'unit', input: iAll, output: oAll, otherUnits: 0, usd: null };
    const u = meterUnit(p);
    const i = input.byUnit.get(u)?.get(model) ?? 0;
    const o = output.byUnit.get(u)?.get(model) ?? 0;
    const rest = iAll - i + (oAll - o);
    const otherUnits = rest > SAME * Math.max(1, iAll + oAll) ? rest : 0;
    const usd = i + o > 0 || otherUnits === 0 ? costOf(i, o, p) : null;
    return { model, unit: p?.unit || 'unit', input: i, output: o, otherUnits, usd };
  });
  models.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || a.model.localeCompare(b.model));
  return {
    models,
    usd: models.reduce((s, m) => s + (m.usd ?? 0), 0),
    unpriced: models.filter((m) => m.usd == null || m.otherUnits > 0).map((m) => m.model),
  };
}

export interface SandboxUsage {
  /** vCPU-hours billed. */
  cpuHours: number;
  /** GiB-hours of memory billed. */
  ramGibHours: number;
  /** The records read stopped short of the month: the totals are a floor. */
  partial: boolean;
}

/** The records whose period started in the month, summed as billed. */
export function sandboxTotals(records: UsageRecord[], month: string, truncated = false): SandboxUsage {
  const { start, end } = monthSpan(month);
  let cpu = 0;
  let ram = 0;
  for (const r of records) {
    const t = Date.parse(r.period_start);
    if (!(t >= start && t < end)) continue;
    cpu += r.billed_cpu_s || 0;
    ram += r.billed_ram_gib_s || 0;
  }
  return { cpuHours: cpu / 3600, ramGibHours: ram / 3600, partial: truncated };
}

const plural = (unit: string) => (unit.endsWith('s') ? unit : `${unit}s`);

/**
 * "2.4M tokens in · 310K out", or "1.2K seconds" when nothing went out; use
 * metered in another unit is added as "+ 40 in other units".
 */
export function usageText(m: ModelUsage): string {
  const other = m.otherUnits > 0 ? `${compact(m.otherUnits)} in other units` : '';
  if (m.input === 0 && m.output === 0 && other) return other;
  const own =
    m.output === 0
      ? `${compact(m.input)} ${plural(m.unit)}`
      : `${compact(m.input)} ${plural(m.unit)} in · ${compact(m.output)} out`;
  return other ? `${own} + ${other}` : own;
}

/** 0.15 → "0.15"; 12 → "12"; 0.004 → "<0.01". */
export function hours(n: number): string {
  if (n === 0) return '0';
  if (n < 0.01) return '<0.01';
  return (+n.toFixed(2)).toLocaleString('en-US');
}
