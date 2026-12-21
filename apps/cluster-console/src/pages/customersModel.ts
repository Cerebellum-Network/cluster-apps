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
  /** The highest of its buckets' peaks (requests at once); the buckets' peaks need not fall together. */
  peakInFlight: number;
  /** Refused at the bucket's own limit, summed. */
  refusedAtLimit: number;
  /** Refused because the model was full, summed. */
  refusedModelFull: number;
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
 * (no delegation, not configured, or failed). `covered` is the owner keys that
 * answer was asked about: an owner is called unregistered only when it is in
 * there and in neither (a new owner on a poll waits for its read; the list is
 * capped, so its silence says nothing).
 */
export function buildCustomers(
  buckets: CustomerBucket[],
  accounts: Map<string, AdminAccount> | null,
  registered: AdminAccount[] | null,
  prices: UnitPrices | null,
  covered: ReadonlySet<string> | null = null,
): CustomerRow[] {
  const known = new Map<string, AdminAccount>();
  for (const a of registered ?? []) known.set(norm(a.account), a);
  for (const [k, a] of accounts ?? []) known.set(norm(k), a);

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
        unregistered: !!owner && !a && accounts !== null && !!covered?.has(owner),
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
      const i = (r.inference ??= {
        requests: 0,
        gpuUnits: 0,
        tokensIn: 0,
        tokensOut: 0,
        peakInFlight: 0,
        refusedAtLimit: 0,
        refusedModelFull: 0,
      });
      i.requests += b.inference.requests;
      i.gpuUnits += b.inference.gpu_units;
      i.tokensIn += b.inference.tokens_in;
      i.tokensOut += b.inference.tokens_out;
      // A console backend from before these fields leaves them out.
      i.peakInFlight = Math.max(i.peakInFlight, b.inference.peak_in_flight ?? 0);
      i.refusedAtLimit += b.inference.refused_at_limit ?? 0;
      i.refusedModelFull += b.inference.refused_model_full ?? 0;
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
  return sortCustomers([...rows.values()], { key: 'spend', dir: 'desc' });
}

export type SortKey = 'customer' | 'plan' | 'spend' | 'tokens' | 'refused' | 'cpu' | 'recent';
export type SortDir = 'asc' | 'desc';
export interface Sort {
  key: SortKey;
  dir: SortDir;
}

/** The way a header sorts on its first click: names A to Z, amounts and times largest first. */
export const FIRST_DIR: Record<SortKey, SortDir> = {
  customer: 'asc',
  plan: 'asc',
  spend: 'desc',
  tokens: 'desc',
  refused: 'desc',
  cpu: 'desc',
  recent: 'desc',
};

/** A click on a header: the other way round on the sorted one, else its first way. */
export const nextSort = (cur: Sort, key: SortKey): Sort =>
  cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: FIRST_DIR[key] };

/**
 * Spend, else (prices unknown) the compute units themselves: a GPU unit is an
 * H100-second, so GPU units first, then vCPU-seconds.
 */
const spendOrUnits = (r: CustomerRow) =>
  r.spend ? r.spend.total : isActive(r) ? (r.inference?.gpuUnits ?? 0) * 1e6 + (r.sandboxes?.billedCpuS ?? 0) : null;

/** What a column sorts on; null is a customer with nothing there, listed last whichever way. */
const VALUE: Record<SortKey, (r: CustomerRow) => number | string | null> = {
  customer: (r) => r.label.toLowerCase(),
  plan: (r) => r.registered?.plan ?? null,
  spend: spendOrUnits,
  tokens: (r) => (r.inference ? r.inference.tokensIn + r.inference.tokensOut : null),
  refused: (r) => (r.inference ? r.inference.refusedAtLimit + r.inference.refusedModelFull : null),
  cpu: (r) => r.sandboxes?.billedCpuS ?? null,
  recent: (r) => (r.lastActive ? Date.parse(r.lastActive) : null),
};

/** Sorted by one column; a tie goes to the one in use, then by label. */
export function sortCustomers(rows: CustomerRow[], sort: Sort): CustomerRow[] {
  const v = VALUE[sort.key];
  const sign = sort.dir === 'asc' ? 1 : -1;
  const cmp = (x: CustomerRow, y: CustomerRow) => {
    const a = v(x);
    const b = v(y);
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return sign * (typeof a === 'string' || typeof b === 'string' ? `${a}`.localeCompare(`${b}`) : a - b);
  };
  return [...rows].sort(
    (x, y) => cmp(x, y) || Number(isActive(y)) - Number(isActive(x)) || x.label.localeCompare(y.label),
  );
}

export type Activity = 'all' | 'active' | 'idle';

export interface CustomerFilter {
  /** See `searchMatches`: email, name or plan, an account key's start, or a bucket id. */
  q: string;
  activity: Activity;
  /** Only customers that used this service; null for any. */
  service: Service | null;
}

const DIGITS = /^\d+$/;
const HEX = /^[0-9a-f]+$/;

/**
 * Whether a customer matches a search, case ignored:
 *  - all digits: a bucket id, exactly (not a stretch of someone's key);
 *  - hex, with or without 0x: the start of the account key;
 *  - and always: a substring of the email, name or plan.
 */
export function searchMatches(r: CustomerRow, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (DIGITS.test(q)) {
    if (r.buckets.some((b) => `${b.bucket}` === q)) return true;
  } else {
    const hex = q.replace(/^0x/, '');
    if (hex && HEX.test(hex) && r.account?.startsWith(hex)) return true;
  }
  return [r.registered?.email, r.registered?.name, r.registered?.plan].some((t) => t?.toLowerCase().includes(q));
}

export function matches(r: CustomerRow, f: CustomerFilter): boolean {
  if (f.activity === 'active' && !isActive(r)) return false;
  if (f.activity === 'idle' && isActive(r)) return false;
  if (f.service && r[f.service] === null) return false;
  return searchMatches(r, f.q);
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

/** One CSV field: quoted when it holds a comma, a quote or a line break; a formula's leading sign defused. */
function csvField(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? (Number.isFinite(v) ? `${v}` : '') : v;
  // A spreadsheet runs a cell that starts with = + - @ as a formula, and a leading tab or CR can hide one.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** Dollars to 12 places with no trailing zeros, so a tiny spend is not exported as 0. */
const dollars = (n: number): string => {
  const t = n.toFixed(12);
  return t.includes('.') ? t.replace(/\.?0+$/, '') : t;
};

/** Marks the file UTF-8 for Excel, which would read accented names as Windows-1252. */
export const CSV_BOM = '\uFEFF';

/**
 * The customers as CSV, in the order given (the search, filters and sort
 * shown), every page: a row per customer, use summed over its buckets. Hours
 * of compute, not seconds; dollars at the cluster's unit prices, empty when
 * the prices are unknown; a service it did not use is empty, not 0.
 */
export function customersCsv(rows: CustomerRow[]): string {
  const head = [
    'customer',
    'email',
    'name',
    'account',
    'registered',
    'plan',
    'buckets',
    'spend_usd',
    'spend_inference_usd',
    'spend_sandboxes_usd',
    'requests',
    'tokens_in',
    'tokens_out',
    'gpu_units',
    'peak_in_flight',
    'refused_at_limit',
    'refused_model_full',
    'sandboxes',
    'billed_vcpu_hours',
    'billed_gib_hours',
    'last_active',
  ];
  const lines = rows.map((r) => {
    const i = r.inference;
    const s = r.sandboxes;
    return [
      r.label,
      r.registered?.email,
      r.registered?.name,
      r.account ? `0x${r.account}` : null,
      r.registered ? 'yes' : r.unregistered ? 'no' : null,
      r.registered?.plan,
      [...new Set(r.buckets.map((b) => b.bucket))].join(' '),
      r.spend ? dollars(r.spend.total) : null,
      r.spend ? dollars(r.spend.inference) : null,
      r.spend ? dollars(r.spend.sandboxes) : null,
      i ? round(i.requests, 0) : null,
      i ? round(i.tokensIn, 0) : null,
      i ? round(i.tokensOut, 0) : null,
      i ? round(i.gpuUnits, 4) : null,
      i ? round(i.peakInFlight, 0) : null,
      i ? round(i.refusedAtLimit, 0) : null,
      i ? round(i.refusedModelFull, 0) : null,
      s ? s.sandboxes : null,
      s ? round(s.billedCpuS / 3600, 4) : null,
      s ? round(s.billedRamGibS / 3600, 4) : null,
      r.lastActive,
    ]
      .map(csvField)
      .join(',');
  });
  return CSV_BOM + [head.join(','), ...lines].join('\r\n') + '\r\n';
}

/** A key from the URL, decoded; one with a malformed % is used as it is. */
export function decodeKey(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
