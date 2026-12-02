/**
 * What a month was used, live, for the Billing page: the gateways' own meters
 * times the prices. Kept free of React so the rules are tested on their own.
 *
 * - Inference: the inference gateway's `inference_gateway_usage_total`, one
 *   instant `increase` over the month per direction, `sum by (model)`, times
 *   the model's manifest price (per unit, in and out). `cached` is part of
 *   `input`, so it is not counted again.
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
  input: number;
  output: number;
  /** Null when the model has no price, so the page says so instead of $0. */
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
 * What to ask the gateway for a month: the read's time (the month's end, or
 * now for the open month) and how far back it looks (to the month's start).
 * Null for a month that has not started.
 */
export function monthRead(month: string, now: number): { at: number; windowMs: number } | null {
  const { start, end } = monthSpan(month);
  if (now <= start) return null;
  const at = Math.min(now, end);
  return { at, windowMs: at - start };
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
 * Per-model use (by direction) and prices → the month's inference rows,
 * dearest first, then by name.
 */
export function priceInference(
  input: Map<string, number>,
  output: Map<string, number>,
  pricing: Map<string, Pricing | undefined>,
): InferenceUsage {
  const names = new Set([...input.keys(), ...output.keys()]);
  const models: ModelUsage[] = [...names].map((model) => {
    const i = input.get(model) ?? 0;
    const o = output.get(model) ?? 0;
    const p = pricing.get(model);
    return { model, unit: p?.unit || 'unit', input: i, output: o, usd: costOf(i, o, p) };
  });
  models.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || a.model.localeCompare(b.model));
  return {
    models,
    usd: models.reduce((s, m) => s + (m.usd ?? 0), 0),
    unpriced: models.filter((m) => m.usd == null).map((m) => m.model),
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

/** "2.4M tokens in · 310K out", or "1,200 seconds" when nothing went out. */
export function usageText(m: ModelUsage): string {
  if (m.output === 0) return `${compact(m.input)} ${plural(m.unit)}`;
  return `${compact(m.input)} ${plural(m.unit)} in · ${compact(m.output)} out`;
}

/** 0.15 → "0.15"; 12 → "12"; 0.004 → "<0.01". */
export function hours(n: number): string {
  if (n === 0) return '0';
  if (n < 0.01) return '<0.01';
  return (+n.toFixed(2)).toLocaleString('en-US');
}
