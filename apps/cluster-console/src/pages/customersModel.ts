import type { AdminAccount } from '~/api/accounts';
import type { UnitPrices } from '~/api/prices';
import type { CustomerBucket } from '~/api/types';
import { shortKey } from '~/format';

/** The services a customer's use is read from today. Storage and delivery per customer are not read yet. */
export type Service = 'inference' | 'sandboxes';
export const SERVICES: Service[] = ['inference', 'sandboxes'];
export const SERVICE_LABEL: Record<Service, string> = { inference: 'Inference', sandboxes: 'Sandboxes' };

export interface InferenceUse {
  requests: number;
  gpuUnits: number;
  tokensIn: number;
  tokensOut: number;
}

export interface SandboxUse {
  sandboxes: number;
  billedCpuS: number;
  billedRamGibS: number;
}

/** What a customer's use costs at the cluster's unit prices, per service. */
export interface Spend {
  inference: number;
  sandboxes: number;
  total: number;
}

/**
 * One customer: an account with its buckets' use, a registered account with
 * none in the period, or, when a bucket's owner is not known, the bucket alone.
 */
export interface CustomerRow {
  key: string;
  /** The owner's key (hex, no 0x); null when the console backend could not read it. */
  account: string | null;
  /** Email, else name, else the short key, else "Bucket N". */
  label: string;
  /** What else names it: the name under an email, the short key under a name. */
  detail: string | null;
  /** The Payment Service's account; null when it does not know the key, or was not read. */
  registered: AdminAccount | null;
  /** True when the Payment Service was read and does not know this key. */
  unregistered: boolean;
  buckets: CustomerBucket[];
  inference: InferenceUse | null;
  sandboxes: SandboxUse | null;
  /** null when the prices are not known. */
  spend: Spend | null;
  /** The last sandbox record; inference carries no time. */
  lastActive: string | null;
}

export const services = (r: CustomerRow): Service[] => SERVICES.filter((s) => r[s] !== null);
export const isActive = (r: CustomerRow) => r.inference !== null || r.sandboxes !== null;

const norm = (k: string) => k.toLowerCase().replace(/^0x/, '');

/**
 * Priced the way the chain charges (DAC bills compute units at the cluster's
 * unit prices): GPU units × gpu + billed CPU-s × cpu + billed GiB-s × ram.
 * An estimate: what a balance is charged is the Payment Service's figure.
 */
export function spendOf(inf: InferenceUse | null, sbx: SandboxUse | null, p: UnitPrices | null): Spend | null {
  if (!p) return null;
  const inference = inf ? inf.gpuUnits * p.gpu : 0;
  const sandboxes = sbx ? sbx.billedCpuS * p.cpu + sbx.billedRamGibS * p.ram : 0;
  return { inference, sandboxes, total: inference + sandboxes };
}

function names(owner: string | null, a: AdminAccount | undefined, bucket: number) {
  return {
    label: a?.email || a?.name || (owner ? shortKey(owner) : `Bucket ${bucket}`),
    detail: a?.email ? (a.name ?? (owner ? shortKey(owner) : null)) : a?.name && owner ? shortKey(owner) : null,
  };
}

/**
 * Every customer: the buckets grouped by owner, and every registered account
 * that used nothing in the period. `accounts` is the Payment Service's answer
 * for the owners and `registered` its account list; null when it was not read
 * (no delegation, not configured, or failed).
 */
export function buildCustomers(
  buckets: CustomerBucket[],
  accounts: Map<string, AdminAccount> | null,
  registered: AdminAccount[] | null,
  prices: UnitPrices | null,
): CustomerRow[] {
  const known = new Map<string, AdminAccount>();
  for (const a of registered ?? []) known.set(norm(a.account), a);
  for (const [k, a] of accounts ?? []) known.set(norm(k), a);
  const read = accounts !== null || registered !== null;

  const rows = new Map<string, CustomerRow>();
  for (const b of buckets) {
    const owner = b.account ? norm(b.account) : null;
    const key = owner ?? `bucket:${b.bucket}`;
    let r = rows.get(key);
    if (!r) {
      const a = owner ? known.get(owner) : undefined;
      r = {
        key,
        account: owner,
        ...names(owner, a, b.bucket),
        registered: a ?? null,
        unregistered: !!owner && read && !a,
        buckets: [],
        inference: null,
        sandboxes: null,
        spend: null,
        lastActive: null,
      };
      rows.set(key, r);
    }
    r.buckets.push(b);
    if (b.inference) {
      const i = (r.inference ??= { requests: 0, gpuUnits: 0, tokensIn: 0, tokensOut: 0 });
      i.requests += b.inference.requests;
      i.gpuUnits += b.inference.gpu_units;
      i.tokensIn += b.inference.tokens_in;
      i.tokensOut += b.inference.tokens_out;
    }
    if (b.sandboxes) {
      const s = (r.sandboxes ??= { sandboxes: 0, billedCpuS: 0, billedRamGibS: 0 });
      s.sandboxes += b.sandboxes.sandboxes;
      s.billedCpuS += b.sandboxes.billed_cpu_s;
      s.billedRamGibS += b.sandboxes.billed_ram_gib_s;
    }
    if (b.last_active && (!r.lastActive || Date.parse(b.last_active) > Date.parse(r.lastActive))) {
      r.lastActive = b.last_active;
    }
  }
  for (const r of rows.values()) r.spend = spendOf(r.inference, r.sandboxes, prices);

  for (const a of registered ?? []) {
    const k = norm(a.account);
    if (rows.has(k)) continue;
    rows.set(k, {
      key: k,
      account: k,
      ...names(k, a, 0),
      registered: a,
      unregistered: false,
      buckets: [],
      inference: null,
      sandboxes: null,
      spend: prices ? { inference: 0, sandboxes: 0, total: 0 } : null,
      lastActive: null,
    });
  }
  return sortCustomers([...rows.values()], 'spend');
}

export type SortKey = 'spend' | 'tokens' | 'cpu' | 'recent' | 'newest';
export const SORT_LABEL: Record<SortKey, string> = {
  spend: 'Spend',
  tokens: 'Tokens',
  cpu: 'Sandbox vCPU-hours',
  recent: 'Last active',
  newest: 'Newest account',
};

const by = (f: (r: CustomerRow) => number) => (x: CustomerRow, y: CustomerRow) => f(y) - f(x);
const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0);
const tokens = (r: CustomerRow) => (r.inference ? r.inference.tokensIn + r.inference.tokensOut : 0);
/**
 * Spend, else (prices unknown) the compute units themselves: a GPU unit is an
 * H100-second, so GPU units first, then vCPU-seconds.
 */
const spendOrUnits = (r: CustomerRow) =>
  r.spend ? r.spend.total : (r.inference?.gpuUnits ?? 0) * 1e6 + (r.sandboxes?.billedCpuS ?? 0);

/** Largest first; a tie goes to the one in use, then by label. */
export function sortCustomers(rows: CustomerRow[], key: SortKey): CustomerRow[] {
  const f = {
    spend: by(spendOrUnits),
    tokens: by(tokens),
    cpu: by((r) => r.sandboxes?.billedCpuS ?? 0),
    recent: by((r) => time(r.lastActive)),
    newest: by((r) => time(r.registered?.created_at)),
  }[key];
  return [...rows].sort(
    (x, y) => f(x, y) || Number(isActive(y)) - Number(isActive(x)) || x.label.localeCompare(y.label),
  );
}

export type Activity = 'all' | 'active' | 'idle';

export interface CustomerFilter {
  /** Email, name, account key (with or without 0x), bucket id or plan; case ignored. */
  q: string;
  activity: Activity;
  /** Only customers that used this service; null for any. */
  service: Service | null;
}

export function matches(r: CustomerRow, f: CustomerFilter): boolean {
  if (f.activity === 'active' && !isActive(r)) return false;
  if (f.activity === 'idle' && isActive(r)) return false;
  if (f.service && r[f.service] === null) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    r.label,
    r.detail ?? '',
    r.registered?.email ?? '',
    r.registered?.name ?? '',
    r.registered?.plan ?? '',
    r.account ?? '',
    ...r.buckets.map((b) => `${b.bucket}`),
  ]
    .join('\n')
    .toLowerCase();
  return hay.includes(q.replace(/^0x/, ''));
}

export interface Page<T> {
  rows: T[];
  /** 0-based, clamped to the last page. */
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
}

/** One page of `rows`; a page past the last shows the last. */
export function pageOf<T>(rows: T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  const from = p * size;
  const slice = rows.slice(from, from + size);
  return {
    rows: slice,
    page: p,
    pages,
    from: slice.length ? from + 1 : 0,
    to: from + slice.length,
    total: rows.length,
  };
}

/** The distinct owner keys of the buckets, to ask the Payment Service about. */
export const ownerKeys = (buckets: CustomerBucket[]): string[] =>
  [...new Set(buckets.flatMap((b) => (b.account ? [norm(b.account)] : [])))].sort();
