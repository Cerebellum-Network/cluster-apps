import { explain, type AccountLimits, Balance, OwnLimits, Transaction } from '../api/customer';
import { PaymentError } from '../api/payment';
import type { PlanLimits } from '../api/plans';

/** The deposit in dollars: what is left of the top-ups through the Payment Service, at the price paid. */
export const depositUsd = (b: Balance) => b.usd_micros / 1e6;

/** CERE from planck (10^-10 CERE), exact to the planck before it becomes a number. */
export function cere(planck: string | null | undefined): number {
  if (!planck || !/^\d+$/.test(planck)) return 0;
  const p = BigInt(planck);
  return Number(p / 10_000_000_000n) + Number(p % 10_000_000_000n) / 1e10;
}

/**
 * How many days the deposit lasts at the period's spend, or null when it
 * cannot be said: nothing spent, or CERE on the deposit that has no dollar
 * figure (the chain takes that first, so dollars alone would undercount).
 */
export function runwayDays(
  b: Balance | null | undefined,
  spend: number | null | undefined,
  hours: number,
): number | null {
  if (!b || !spend || spend <= 0 || hours <= 0 || cere(b.direct_planck) > 0) return null;
  return depositUsd(b) / (spend / (hours / 24));
}

/** How long the deposit lasts, in words: nothing left, less than a day, about N days, or over a year. */
export const lastsFor = (days: number) =>
  days <= 0
    ? 'nothing left'
    : days < 1
      ? 'lasts less than a day'
      : days > 365
        ? 'lasts over a year'
        : `lasts about ${Math.round(days)} days`;

/** A deposit that runs out within this many days is called out. */
export const SHORT_RUNWAY_DAYS = 14;

/** One editable limit: what the plan gives, what the account has of its own, and what applies. */
export interface LimitRow {
  /** `all`, `storage`, `delivery`, or `model:<id>`. */
  key: string;
  label: string;
  sub?: string;
  unit: string;
  plan: number | null;
  /** The account's own: a number, null (the plan's limit lifted), or undefined (none of its own). */
  own: number | null | undefined;
  applies: number | null;
  /** The least the field takes. */
  min: number;
}

const n = (v: number | undefined | null) => (typeof v === 'number' ? v : null);

/** The limits as rows: inference for the whole account, each model capped, then storage and delivery. */
export function limitRows(l: AccountLimits): LimitRow[] {
  const own = l.override ?? {};
  const has = <K extends keyof OwnLimits>(k: K) => Object.prototype.hasOwnProperty.call(own, k);
  const ownOf = <K extends 'inference_max_in_flight' | 'storage_gb' | 'delivery_gb_month'>(k: K) =>
    has(k) ? (own[k] ?? null) : undefined;
  const planModels = l.plan_limits.inference?.models ?? {};
  const ownModels = own.inference === null ? null : (own.inference?.models ?? {});
  const appliedModels = l.limits.inference?.models ?? {};
  const models = [...new Set([...Object.keys(planModels), ...Object.keys(ownModels ?? {})])].sort((a, b) =>
    a === '*' ? 1 : b === '*' ? -1 : a.localeCompare(b),
  );
  return [
    {
      key: 'all',
      label: 'All models together',
      sub: 'requests at once, across the account’s keys',
      unit: 'requests',
      plan: n(l.plan_limits.inference_max_in_flight),
      own: ownOf('inference_max_in_flight'),
      applies: n(l.limits.inference_max_in_flight),
      min: 1,
    },
    ...models.map((m) => ({
      key: `model:${m}`,
      label: m === '*' ? 'Every other model' : m,
      sub: 'requests at once on this model',
      unit: 'requests',
      plan: n(planModels[m]?.maxInFlight),
      own:
        ownModels === null
          ? null
          : Object.prototype.hasOwnProperty.call(ownModels, m)
            ? (ownModels[m]?.maxInFlight ?? null)
            : undefined,
      applies: n(appliedModels[m]?.maxInFlight),
      min: 1,
    })),
    {
      key: 'storage',
      label: 'Storage',
      sub: 'bytes held',
      unit: 'GB',
      plan: n(l.plan_limits.storage_gb),
      own: ownOf('storage_gb'),
      applies: n(l.limits.storage_gb),
      min: 0,
    },
    {
      key: 'delivery',
      label: 'Delivery',
      sub: 'served from the cache nodes, a month',
      unit: 'GB',
      plan: n(l.plan_limits.delivery_gb_month),
      own: ownOf('delivery_gb_month'),
      applies: n(l.limits.delivery_gb_month),
      min: 0,
    },
  ];
}

/** The text a limit's field starts with: its own number, "no limit" when lifted, else empty (the plan's). */
export const draftOf = (r: LimitRow) => (r.own === undefined ? '' : r.own === null ? NO_LIMIT : `${r.own}`);

export const NO_LIMIT = 'no limit';

/** A field's text read: undefined (the plan's), null (no limit), a whole number, or an error. */
export function parseLimit(s: string, min: number): { value: number | null | undefined } | { error: string } {
  const t = s.trim().toLowerCase();
  if (!t) return { value: undefined };
  if (t === NO_LIMIT) return { value: null };
  if (!/^\d+$/.test(t)) return { error: `a whole number, or "${NO_LIMIT}"` };
  const v = Number(t);
  if (v < min) return { error: `at least ${min}` };
  return { value: v };
}

/**
 * The account's own limits from the fields; null when it has none (back on
 * its plan's), or the first field that is not a limit.
 */
export function ownFrom(
  rows: LimitRow[],
  draft: Record<string, string>,
): { own: OwnLimits | null } | { error: string } {
  const own: OwnLimits = {};
  const models: Record<string, { maxInFlight: number } | null> = {};
  for (const r of rows) {
    const p = parseLimit(draft[r.key] ?? '', r.min);
    if ('error' in p) return { error: `${r.label}: ${p.error}` };
    if (p.value === undefined) continue;
    if (r.key === 'all') own.inference_max_in_flight = p.value;
    else if (r.key === 'storage') own.storage_gb = p.value;
    else if (r.key === 'delivery') own.delivery_gb_month = p.value;
    else models[r.key.slice('model:'.length)] = p.value === null ? null : { maxInFlight: p.value };
  }
  if (Object.keys(models).length) own.inference = { models };
  return { own: Object.keys(own).length ? own : null };
}

/** The plan's limits in one line. */
export function planLine(l: PlanLimits): string {
  const parts: string[] = [];
  if (l.inference_max_in_flight != null) parts.push(`inference ${l.inference_max_in_flight} at once`);
  const capped = Object.keys(l.inference?.models ?? {}).length;
  if (capped) parts.push(`${capped} model cap${capped === 1 ? '' : 's'}`);
  if (l.storage_gb != null) parts.push(`storage ${l.storage_gb} GB`);
  if (l.delivery_gb_month != null) parts.push(`delivery ${l.delivery_gb_month} GB a month`);
  return parts.length ? parts.join(' · ') : 'no limits';
}

export const TX_LABEL: Record<Transaction['type'], string> = {
  topup: 'Top-up',
  charge: 'Charge',
  plan_fee: 'Plan fee',
  plan_credit: 'Plan credit',
  credit: 'Credit',
};

/** A transaction's amount, signed by what it cost or gave the customer: a plan fee is −$X (paid by card; the deposit does not move). */
export function txAmount(t: Transaction): { usd: number; sign: '+' | '−' | '' } {
  const usd = t.usd_micros / 1e6;
  if (t.type === 'charge') return { usd, sign: '−' };
  if (t.type === 'plan_fee') return { usd, sign: '−' };
  return { usd, sign: '+' };
}

const REASON: Record<string, string> = {
  trial_signup: 'Trial on sign-up',
  trial_card: 'Trial on the first card',
};

/** What the transaction was, in words. */
export function txDetails(t: Transaction, fmtTime: (iso: string) => string): string {
  switch (t.type) {
    case 'charge': {
      const direct = cere(t.direct_planck);
      const span = t.period_start ? `Use ${fmtTime(t.period_start)} – ${fmtTime(t.at)}` : 'Use';
      return direct > 0 ? `${span} · ${direct.toLocaleString('en-US', { maximumFractionDigits: 4 })} CERE` : span;
    }
    case 'topup':
      return [
        t.card_last4 ? `Card •••• ${t.card_last4}` : 'Top-up',
        t.status && t.status !== 'succeeded' ? t.status : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'plan_fee':
      return `${t.plan ?? 'Plan'} · card · balance unchanged`;
    case 'plan_credit':
      return 'The plan’s included use, on the deposit';
    case 'credit':
      return t.reason ? (REASON[t.reason] ?? t.reason) : 'Credit';
  }
}

/** What the manager is told when changing a plan fails. */
export function planChangeError(e: unknown): string {
  if (e instanceof PaymentError) {
    if (e.code === 'paid_by_card')
      return 'The customer pays its plan by card now: it changes the plan in the Developer Console.';
    if (e.code === 'plan_retired') return 'That plan is retired and takes no new accounts.';
  }
  return `Could not change the plan: ${explain(e).message}`;
}

/**
 * The Idempotency-Key for a change: the one minted for this very request
 * (`sig`) when it is tried again, so a retry after a timeout is a replay; a
 * new one for a different request. `slot` is what the last try kept.
 */
export function idempotencyFor(
  slot: { sig: string; key: string } | null,
  sig: string,
  mint: () => string = () => crypto.randomUUID(),
): { sig: string; key: string } {
  return slot && slot.sig === sig ? slot : { sig, key: mint() };
}
