import type { AdminPlan, ApplyTo, PlanLimits, PlanTerms } from '~/api/plans';
import type { Tone } from '~/components/ui';

/** What the Plans page says about a plan, apart from React: tested on its own. */

const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const usd = (cents: number) => usdFmt.format(cents / 100);

export function feeLabel(p: Pick<PlanTerms, 'fee_cents'>): string {
  return p.fee_cents === 0 ? 'No fee' : `${usd(p.fee_cents)} a month`;
}

/** The limits a plan sets, one line each: the whole account first, then the catch-all model. */
export function limitLines(l: PlanLimits | undefined): string[] {
  const out: string[] = [];
  const total = l?.inference_max_in_flight;
  if (total !== undefined) out.push(`${intFmt.format(total)} requests at once, all models`);
  const models = l?.inference?.models ?? {};
  const patterns = Object.keys(models).sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b)));
  for (const m of patterns) {
    const n = intFmt.format(models[m].maxInFlight);
    if (m !== '*') out.push(`${m}: ${n} at once`);
    else out.push(total !== undefined ? `${n} at most on each model` : `${n} requests at once per model`);
  }
  if (l?.storage_gb !== undefined) out.push(`${intFmt.format(l.storage_gb)} GB storage`);
  if (l?.delivery_gb_month !== undefined) out.push(`${intFmt.format(l.delivery_gb_month)} GB delivery a month`);
  return out;
}

/** Every account on the plan now: those that chose it, and on the default plan those on it without choosing. */
export const holders = (p: Pick<AdminPlan, 'accounts' | 'default_accounts'>) => p.accounts + p.default_accounts;

/** How full a plan is against its cap. */
export function seats(p: Pick<AdminPlan, 'accounts' | 'default_accounts' | 'for_sale'>): {
  text: string;
  soldOut: boolean;
} {
  const n = holders(p);
  if (p.for_sale === null) return { text: `${intFmt.format(n)} · no cap`, soldOut: false };
  return { text: `${intFmt.format(n)} of ${intFmt.format(p.for_sale)}`, soldOut: n >= p.for_sale };
}

/** Whether new accounts can take the plan, and why not. Mirrors the service's own check. */
export function planStatus(p: AdminPlan): { label: string; tone: Tone; why: string } {
  if (p.retired_at) return { label: 'Retired', tone: 'neutral', why: 'Takes no new accounts.' };
  if (!p.public)
    return {
      label: 'Agreed one to one',
      tone: 'primary',
      why: 'Not offered in the Developer Console: accounts are put on it by agreement.',
    };
  if (seats(p).soldOut)
    return {
      label: 'Sold out',
      tone: 'warning',
      why: p.default
        ? 'As many accounts are on it as its cap allows: every account starts on it, so new sign-ups are refused.'
        : 'As many accounts are on it as its cap allows: the Developer Console shows it as sold out and moves no account onto it.',
    };
  return { label: 'On sale', tone: 'success', why: 'Offered to every account in the Developer Console.' };
}

/** Plan fees fall on the 1st (UTC): the start of the period after `now`. */
export function nextPeriod(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export const dayLabel = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const accounts = (n: number) => `${intFmt.format(n)} ${n === 1 ? 'account' : 'accounts'}`;
/** A verb agreeing with a count: verb(1, 'keep') is 'keeps'. */
const verb = (n: number, v: string) => (n === 1 ? (v === 'have' ? 'has' : `${v}s`) : v);

/** What a new version changes for an account: what it pays, what it may use, or both. */
export function changeKind(from: PlanTerms, to: PlanTerms): { fee: boolean; limits: boolean } {
  const paid = new Set(['Monthly fee', 'Included use a month']);
  const d = termsDiff(from, to);
  return { fee: d.some((x) => paid.has(x.what)), limits: d.some((x) => !paid.has(x.what)) };
}

/**
 * Who a published version reaches, and when, in the words of the confirm step.
 * To all, the accounts following the plan (those already waiting for the
 * newest version at their next fee included) get new limits at once (a limit
 * is not paid for) and a new fee or included use at their next fee. The texts
 * name no version for it: a change of limits publishes an interim version for
 * each fee still paid, so the newest version's number depends on who waits.
 * To new accounts only, the next version is the newest, and is named.
 */
export function publishImpact(p: AdminPlan, applyTo: ApplyTo, now: Date, to: PlanTerms): string[] {
  const kind = changeKind(p, to);
  const both = applyTo === 'all' && kind.fee && kind.limits;
  const next = p.version + 1;
  const on = dayLabel(nextPeriod(now));
  const n = holders(p);
  const following = n - p.pinned;
  const takers = p.default ? `New accounts, and accounts that take ${p.name},` : `Accounts that take ${p.name}`;
  if (applyTo === 'new_accounts') {
    return [
      n === 0
        ? `No account is on ${p.name} yet.`
        : n === 1
          ? `The 1 account on ${p.name} now keeps the version it has: it is pinned to it.`
          : `The ${accounts(n)} on ${p.name} now keep the version they have: they are pinned to it.`,
      `${takers} from now get version ${next}.`,
    ];
  }
  const its = following === 1 ? 'its' : 'their';
  const who = `${accounts(following)} on ${p.name}`;
  const out =
    following === 0
      ? [`No account follows ${p.name}'s current version.`]
      : both
        ? [
            `${who} ${verb(following, 'get')} the new limits at once, at the fee ${following === 1 ? 'it pays' : 'they pay'} now, and the new fee and included use at ${its} next fee on ${on}.`,
          ]
        : kind.fee
          ? [
              `${who} ${verb(following, 'keep')} the fee and included use ${following === 1 ? 'it has' : 'they have'} until ${its} next fee on ${on}, then ${verb(following, 'move')} to the new ones.`,
            ]
          : [
              `${who} ${verb(following, 'get')} the new limits at once: only the limits change, so nothing waits for the fee.`,
            ];
  out.push(`${takers} from now get the new version at once.`);
  if (p.pinned > 0) out.push(`${accounts(p.pinned)} pinned to an older version ${verb(p.pinned, 'stay')} on it.`);
  return out;
}

/** The pinned accounts' move to the current version, as the unpin confirm says it. */
export function unpinImpact(p: AdminPlan, now: Date): string {
  return `${accounts(p.pinned)} pinned to an older version of ${p.name} ${verb(p.pinned, 'move')} to version ${p.version} on ${dayLabel(nextPeriod(now))}, at ${p.pinned === 1 ? 'its' : 'their'} next fee.`;
}

/**
 * Whether a new version costs more or gives less in any term: a higher fee,
 * less included use, or a limit that is lower or new. Such a change is
 * published to new accounts only, by default (the design's rule).
 */
export function givesLess(from: PlanTerms, to: PlanTerms): boolean {
  if (to.fee_cents > from.fee_cents || to.included_cents < from.included_cents) return true;
  const lower = (a: number | undefined, b: number | undefined) => b !== undefined && (a === undefined || b < a);
  if (lower(from.limits.inference_max_in_flight, to.limits.inference_max_in_flight)) return true;
  const fm = from.limits.inference?.models ?? {};
  const tm = to.limits.inference?.models ?? {};
  // A model with no limit of its own falls under "*", or under nothing.
  const under = (m: Record<string, { maxInFlight: number }>, k: string) => (m[k] ?? m['*'])?.maxInFlight;
  for (const k of new Set([...Object.keys(fm), ...Object.keys(tm)])) {
    if (lower(under(fm, k), under(tm, k))) return true;
  }
  return (
    lower(from.limits.storage_gb, to.limits.storage_gb) ||
    lower(from.limits.delivery_gb_month, to.limits.delivery_gb_month)
  );
}

/** What a new version changes, one "from → to" per term that differs. */
export function termsDiff(from: PlanTerms, to: PlanTerms): { what: string; from: string; to: string }[] {
  const out: { what: string; from: string; to: string }[] = [];
  const add = (what: string, a: string, b: string) => a !== b && out.push({ what, from: a, to: b });
  add('Monthly fee', feeLabel(from), feeLabel(to));
  add('Included use a month', usd(from.included_cents), usd(to.included_cents));
  const atOnce = (n?: number) => (n === undefined ? 'no limit' : `${intFmt.format(n)} at once`);
  add('Requests, all models', atOnce(from.limits.inference_max_in_flight), atOnce(to.limits.inference_max_in_flight));
  const fm = from.limits.inference?.models ?? {};
  const tm = to.limits.inference?.models ?? {};
  const patterns = [...new Set([...Object.keys(fm), ...Object.keys(tm)])].sort((a, b) =>
    a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b),
  );
  for (const m of patterns) {
    const v = (x?: { maxInFlight: number }) => (x ? `${intFmt.format(x.maxInFlight)} at once` : 'no limit');
    add(m === '*' ? 'Requests per model' : `Requests, ${m}`, v(fm[m]), v(tm[m]));
  }
  const gb = (n?: number, unit = 'GB') => (n === undefined ? 'no limit' : `${intFmt.format(n)} ${unit}`);
  add('Storage', gb(from.limits.storage_gb), gb(to.limits.storage_gb));
  add('Delivery a month', gb(from.limits.delivery_gb_month), gb(to.limits.delivery_gb_month));
  return out;
}

/** The terms as the form holds them: text fields, blank meaning "no limit". */
export interface TermsForm {
  fee: string;
  included: string;
  /** Requests at once for the whole account. */
  atOnce: string;
  /** A cap per model under it (optional). */
  models: { pattern: string; max: string }[];
  storage: string;
  delivery: string;
}

const dollars = (cents: number) => (cents % 100 === 0 ? `${cents / 100}` : (cents / 100).toFixed(2));

export function formFromTerms(t: PlanTerms): TermsForm {
  const models = t.limits.inference?.models ?? {};
  const patterns = Object.keys(models).sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b)));
  return {
    fee: dollars(t.fee_cents),
    included: dollars(t.included_cents),
    atOnce: t.limits.inference_max_in_flight === undefined ? '' : `${t.limits.inference_max_in_flight}`,
    models: patterns.map((p) => ({ pattern: p, max: `${models[p].maxInFlight}` })),
    storage: t.limits.storage_gb === undefined ? '' : `${t.limits.storage_gb}`,
    delivery: t.limits.delivery_gb_month === undefined ? '' : `${t.limits.delivery_gb_month}`,
  };
}

export const emptyTerms: TermsForm = {
  fee: '0',
  included: '0',
  atOnce: '',
  models: [],
  storage: '',
  delivery: '',
};

/** Field → what's wrong with it. Empty when the form is good. */
export type FormErrors = Partial<
  Record<'fee' | 'included' | 'atOnce' | 'storage' | 'delivery' | `model${number}`, string>
>;

const MONEY = /^\d+(\.\d{1,2})?$/;
const WHOLE = /^\d+$/;

function cents(s: string): number | null {
  const t = s.trim().replace(/^\$/, '');
  if (!MONEY.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/**
 * The form as the terms the service takes, or what's wrong with it. The
 * service checks the same rules again; these only answer sooner.
 */
export function termsFromForm(f: TermsForm): { terms: PlanTerms } | { errors: FormErrors } {
  const errors: FormErrors = {};
  const fee = cents(f.fee);
  if (fee === null) errors.fee = 'A dollar amount, such as 50 or 49.99.';
  const included = cents(f.included);
  if (included === null) errors.included = 'A dollar amount, such as 10 or 0.';
  const limits: PlanLimits = {};
  const atOnce = f.atOnce.trim();
  if (atOnce !== '') {
    if (!WHOLE.test(atOnce) || Number(atOnce) < 1) errors.atOnce = 'At least 1 request at once, or blank for no limit.';
    else limits.inference_max_in_flight = Number(atOnce);
  }
  const models: Record<string, { maxInFlight: number }> = {};
  f.models.forEach((m, i) => {
    const pattern = m.pattern.trim();
    const max = m.max.trim();
    if (!pattern && !max) return;
    if (!pattern) errors[`model${i}`] = 'Name a model, or * for every other model.';
    else if (models[pattern]) errors[`model${i}`] = `${pattern} is listed twice.`;
    else if (!WHOLE.test(max) || Number(max) < 1) errors[`model${i}`] = 'At least 1 request at once.';
    else models[pattern] = { maxInFlight: Number(max) };
  });
  if (Object.keys(models).length) limits.inference = { models };
  for (const [key, field] of [
    ['storage_gb', 'storage'],
    ['delivery_gb_month', 'delivery'],
  ] as const) {
    const v = f[field].trim();
    if (v === '') continue;
    if (!WHOLE.test(v)) errors[field] = 'Whole GB, or blank for no limit.';
    else limits[key] = Number(v);
  }
  if (Object.keys(errors).length) return { errors };
  return { terms: { fee_cents: fee!, period: 'month', included_cents: included!, limits } };
}

/** The service's plan id rule: lower-case letters, digits, - or _, starting with a letter. */
export const PLAN_ID = /^[a-z][a-z0-9_-]{0,39}$/;

/** A plan id suggested from its name: "Pro Plus" → "pro-plus". */
export function idFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, 40);
}
