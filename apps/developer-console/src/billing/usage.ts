/**
 * What a month was used, live, for the Billing page, priced the way the chain
 * charges: DAC bills compute units, at the cluster's unit prices
 * (DdcClusters.ClustersGovParams, served by payment-service's GET /v1/prices).
 *
 *   Used = GPU units × gpu price + billed CPU-s × cpu price + billed GiB-s × ram price
 *
 * - Inference: the inference gateway's `inference_gateway_gpu_units_total`
 *   (1 GPU unit = 1 H100-second), one instant `increase` over the month,
 *   `sum by (model)`. Tokens (`inference_gateway_usage_total`, in and out) are
 *   read the same way, as the row's label only: they don't drive the dollars.
 *   The gateway's meters keep METRICS_KEPT_MS: an older month can't be read.
 * - Sandboxes: the compute gateway's usage records whose period started in the
 *   month, `billed_cpu_s` and `billed_ram_gib_s` (as billed, not as measured).
 *
 * This is an estimate: what the balance is charged is the service's figure
 * (statements' Charged), and it moves once a charge period.
 */
import type { UsageRecord } from '~/compute/types';
import type { ModelManifest } from '~/inference/gateway';
import type { Prices } from './api';
import { compact } from './format';

export type Pricing = NonNullable<ModelManifest['pricing']>;

/** USD per compute unit, as the chain charges: one CPU-second, one GiB-second of RAM, one GPU unit. */
export interface UnitPrices {
  cpu: number;
  ram: number;
  gpu: number;
}

/** /v1/prices' exact decimal strings as numbers; null when one of them isn't a price. */
export function unitPrices(p: Prices | null | undefined): UnitPrices | null {
  if (!p) return null;
  const n = (v: string) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  const out = { cpu: n(p.cpu_usd_per_unit), ram: n(p.ram_usd_per_unit), gpu: n(p.gpu_usd_per_unit) };
  return Object.values(out).every((v) => Number.isFinite(v) && v >= 0) ? out : null;
}

/** One model's month. */
export interface ModelUsage {
  model: string;
  /** The manifest's unit ("token", "second", …) for the label; "unit" when it names none. */
  unit: string;
  /** The label: use in and out, as the gateway metered it. */
  input: number;
  output: number;
  /** What DAC charges for: GPU units (H100-seconds). */
  gpuUnits: number;
  /** gpuUnits × the GPU price. */
  usd: number;
}

export interface InferenceUsage {
  models: ModelUsage[];
  gpuUnits: number;
  usd: number;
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

/** Per-model meters for a month, as the gateway's `sum by (model)` reads them. */
export interface InferenceMeters {
  input: Map<string, number>;
  output: Map<string, number>;
  gpu: Map<string, number>;
}

/**
 * The month's inference rows at the GPU price, dearest first, then by name. A
 * model with tokens but no GPU units (its manifest prices nothing) costs $0, as
 * the chain charges it.
 */
export function priceInference(
  meters: InferenceMeters,
  manifests: Map<string, Pricing | undefined>,
  prices: UnitPrices,
): InferenceUsage {
  const names = new Set([...meters.input.keys(), ...meters.output.keys(), ...meters.gpu.keys()]);
  const models: ModelUsage[] = [...names].map((model) => {
    const gpuUnits = meters.gpu.get(model) ?? 0;
    return {
      model,
      unit: manifests.get(model)?.unit || 'unit',
      input: meters.input.get(model) ?? 0,
      output: meters.output.get(model) ?? 0,
      gpuUnits,
      usd: gpuUnits * prices.gpu,
    };
  });
  models.sort((a, b) => b.usd - a.usd || a.model.localeCompare(b.model));
  return {
    models,
    gpuUnits: models.reduce((s, m) => s + m.gpuUnits, 0),
    usd: models.reduce((s, m) => s + m.usd, 0),
  };
}

export interface SandboxUsage {
  /** CPU-seconds billed. */
  cpuSeconds: number;
  /** GiB-seconds of memory billed. */
  ramGibSeconds: number;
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
  return { cpuSeconds: cpu, ramGibSeconds: ram, partial: truncated };
}

/** A month's sandboxes at the CPU and RAM prices. */
export function priceSandboxes(s: SandboxUsage, prices: UnitPrices): { cpu: number; ram: number; usd: number } {
  const cpu = s.cpuSeconds * prices.cpu;
  const ram = s.ramGibSeconds * prices.ram;
  return { cpu, ram, usd: cpu + ram };
}

const plural = (unit: string) => (unit.endsWith('s') ? unit : `${unit}s`);

/** "2.4M tokens in · 310K out", or "1.2K seconds" when nothing went out. */
export function usageText(m: ModelUsage): string {
  return m.output === 0
    ? `${compact(m.input)} ${plural(m.unit)}`
    : `${compact(m.input)} ${plural(m.unit)} in · ${compact(m.output)} out`;
}

/** 0.15 → "0.15"; 12 → "12"; 0.004 → "<0.01". */
export function hours(n: number): string {
  if (n === 0) return '0';
  if (n < 0.01) return '<0.01';
  return (+n.toFixed(2)).toLocaleString('en-US');
}
