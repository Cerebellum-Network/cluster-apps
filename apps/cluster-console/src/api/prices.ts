/**
 * The cluster's unit prices, from the Payment Service's public `GET /v1/prices`
 * (read from the chain, DdcClusters.ClustersGovParams): USD per CPU-second, per
 * GiB-second of RAM and per GPU unit (one H100-second), the units DAC charges.
 * The Developer Console prices a month's use the same way (its billing/usage.ts).
 */
export interface Prices {
  cluster_id: string;
  read_at: string;
  cpu_usd_per_unit: string;
  ram_usd_per_unit: string;
  gpu_usd_per_unit: string;
}

/** USD per compute unit. */
export interface UnitPrices {
  cpu: number;
  ram: number;
  gpu: number;
}

/** The service's exact decimal strings as numbers; null when one of them is not a price. */
export function unitPrices(p: Prices | null | undefined): UnitPrices | null {
  if (!p) return null;
  const n = (v: string) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  const out = { cpu: n(p.cpu_usd_per_unit), ram: n(p.ram_usd_per_unit), gpu: n(p.gpu_usd_per_unit) };
  return Object.values(out).every((v) => Number.isFinite(v) && v >= 0) ? out : null;
}

export async function readPrices(
  baseUrl: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<UnitPrices | null> {
  const res = await fetchImpl(`${baseUrl}/v1/prices`, { headers: { Accept: 'application/json' }, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return unitPrices((await res.json()) as Prices);
}
