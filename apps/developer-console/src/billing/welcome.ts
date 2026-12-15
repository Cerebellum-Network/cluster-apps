// The public page (mockup board dv_01): the words and numbers it shows, from
// the cluster's own sources only: plans and trials (GET /v1/plans), unit
// prices (GET /v1/prices) and the model list. Pure functions, unit-tested; a
// figure with no source is left out, never filled in.
import { usd, usdExact } from './format';
import type { Prices } from './api';
import { atOnce, isPaid, perModelLimit, type Plan, type Trials } from './plans';
import type { ClusterSummary } from '~/cluster/useClusterStats';
import type { ModelCard } from '~/inference/model';
import { isChatModel, isSpeechModel } from '~/inference/model';

/** A labelled row on a plan card. */
export interface PlanRow {
  label: string;
  value: string;
}

/** "$0", "$50": a plan's fee in whole dollars when it is, else with cents. */
export function feeAmount(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** "4 vCPU · 8 GiB": the plan's sandboxes at once; null unless the plan sets both. */
export function sandboxLimit(l: Pick<Plan['limits'], 'sandbox_vcpu' | 'sandbox_ram_gib'>): string | null {
  const { sandbox_vcpu: cpu, sandbox_ram_gib: gib } = l;
  return cpu == null || gib == null ? null : `${+cpu.toFixed(2)} vCPU · ${+gib.toFixed(2)} GiB`;
}

/** The plan's one-line pitch: the plan has no text of its own, so it follows from its fee. */
export const planTagline = (p: Pick<Plan, 'fee_cents'>): string =>
  isPaid(p) ? 'Power your apps in production.' : 'Try things out. No commitment, pay as you go.';

/**
 * The plan card's rows (Included use, Inference, Storage, Delivery), only the
 * ones the plan sets (Sandboxes only when it sets both vCPU and GiB).
 * A visitor has no card, so a free plan shows the credits to try.
 */
export function planRows(p: Plan, trials: Trials | null, hasCard = false): PlanRow[] {
  const rows: PlanRow[] = [];
  if (p.included_cents > 0) rows.push({ label: 'Included use', value: `${feeAmount(p.included_cents)} a month` });
  else if (!isPaid(p) && !hasCard && trials) {
    const { signup_cents: signup, card_cents: card } = trials;
    if (signup > 0 && card > 0) {
      const full = trials.full_cents ?? signup + card;
      rows.push({ label: 'Included use', value: `${feeAmount(signup)} to start, ${feeAmount(full)} with a card` });
    } else if (card > 0) {
      rows.push({ label: 'Included use', value: `${feeAmount(card)} with a card` });
    } else if (signup > 0) {
      rows.push({ label: 'Included use', value: `${feeAmount(signup)} once` });
    }
  }
  const a = atOnce(p);
  if (a) {
    const cap = perModelLimit(p);
    rows.push({
      label: 'Inference',
      value:
        a.across === 'all models'
          ? `${a.n} requests at once${cap != null ? `, ${cap} per model` : ''}`
          : `${a.n} requests at once per model`,
    });
  }
  const sandboxes = sandboxLimit(p.limits);
  if (sandboxes) rows.push({ label: 'Sandboxes', value: sandboxes });
  if (p.limits.storage_gb != null) rows.push({ label: 'Storage', value: `${p.limits.storage_gb} GB` });
  if (p.limits.delivery_gb_month != null)
    rows.push({ label: 'Delivery', value: `${p.limits.delivery_gb_month} GB a month` });
  return rows;
}

/** One row of the plans comparison: a label and each plan's value, in the plans' order. */
export interface CompareRow {
  label: string;
  values: string[];
}

/**
 * The Plans tab's comparison table: what each plan sets, from the same fields
 * as the cards (planRows). A limit a plan leaves unset is no limit (PlanLimits);
 * a row no plan sets is left out.
 */
export function compareRows(plans: Plan[]): CompareRow[] {
  const NONE = 'No limit';
  const row = (label: string, value: (p: Plan) => string | null): CompareRow | null => {
    const vs = plans.map(value);
    return vs.some((v) => v != null) ? { label, values: vs.map((v) => v ?? NONE) } : null;
  };
  const sandbox = (p: Plan): string | null => {
    const { sandbox_vcpu: cpu, sandbox_ram_gib: gib } = p.limits;
    const parts = [cpu != null && `${+cpu.toFixed(2)} vCPU`, gib != null && `${+gib.toFixed(2)} GiB`].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
  };
  const rows = [
    { label: 'Monthly fee', values: plans.map((p) => `${feeAmount(p.fee_cents)} a month`) },
    // The monthly credit: a plan without one has none (not "no limit").
    plans.some((p) => p.included_cents > 0)
      ? {
          label: 'Included use',
          values: plans.map((p) => (p.included_cents > 0 ? `${feeAmount(p.included_cents)} a month` : 'None')),
        }
      : null,
    row('Model requests at once', (p) => {
      const a = atOnce(p);
      if (!a) return null;
      const cap = perModelLimit(p);
      return a.across === 'all models' ? `${a.n}${cap != null ? `, ${cap} per model` : ''}` : `${a.n} per model`;
    }),
    row('Sandbox size', sandbox),
    row('Storage', (p) => (p.limits.storage_gb != null ? `${p.limits.storage_gb} GB` : null)),
    row('Delivery', (p) => (p.limits.delivery_gb_month != null ? `${p.limits.delivery_gb_month} GB a month` : null)),
  ];
  return rows.filter((r): r is CompareRow => r != null);
}

/**
 * The sentence under the hero buttons, from the free plan and the trial the
 * cluster gives: the same amounts as the Free plan card (planRows), and only
 * what the service grants (the card trial needs a card; no CERE route).
 */
export function heroNote(plans: Plan[] | null, trials: Trials | null): string {
  const out: string[] = [];
  if (plans?.some((p) => !isPaid(p))) out.push('Free has no monthly fee.');
  const signup = trials && trials.signup_cents > 0 ? trials.signup_cents : 0;
  const card = trials && trials.card_cents > 0 ? trials.card_cents : 0;
  if (signup > 0 && card > 0) {
    const full = trials?.full_cents ?? signup + card;
    out.push(`Get ${feeAmount(signup)} to start, ${feeAmount(full)} with a card; you sign in with a passkey.`);
  } else if (card > 0) {
    out.push(`Add a card and get ${feeAmount(card)} to try; you sign in with a passkey.`);
  } else if (signup > 0) {
    out.push(`Get ${feeAmount(signup)} to try; you sign in with a passkey.`);
  } else {
    out.push('You sign in with a passkey.');
  }
  return out.join(' ');
}

const MIB_PER_GB = 1024;
const MILLION = 1_000_000;
const SECONDS_PER_HOUR = 3600;

/** A unit price in USD from the service's decimal string; null when absent or not a number. */
function unit(v: string | undefined): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The storage and delivery cards' prices, derived from the unit prices; each null when the chain gives none. */
export interface ServicePrices {
  /** Per vCPU-hour and per GiB-hour: the chain's CPU-second and GiB-second prices, the units sandboxes are billed in. */
  sandboxPerVcpuHour: string | null;
  sandboxPerGibHour: string | null;
  storagePerGbMonth: string | null;
  deliveryPerGb: string | null;
  readsPerMillion: string | null;
  writesPerMillion: string | null;
}

export function servicePrices(p: Prices | null): ServicePrices {
  const f = (v: number | null, scale: number) => (v == null ? null : usdExact(v * scale));
  return {
    sandboxPerVcpuHour: f(unit(p?.cpu_usd_per_unit), SECONDS_PER_HOUR),
    sandboxPerGibHour: f(unit(p?.ram_usd_per_unit), SECONDS_PER_HOUR),
    storagePerGbMonth: f(unit(p?.storage_usd_per_mib_month), MIB_PER_GB),
    deliveryPerGb: f(unit(p?.transfer_usd_per_mib), MIB_PER_GB),
    readsPerMillion: f(unit(p?.get_usd_per_request), MILLION),
    writesPerMillion: f(unit(p?.put_usd_per_request), MILLION),
  };
}

/** The Inference card's "from": the lowest per-token price (in or out) over the priced token models; null when none. */
export function inferenceFrom(cards: ModelCard[]): string | null {
  let min: number | null = null;
  for (const c of cards) {
    const p = c.pricing;
    if (!p || (p.unit ?? 'token') !== 'token') continue;
    for (const v of [p.inputCost, p.outputCost]) {
      if (v != null && v > 0 && (min == null || v < min)) min = v;
    }
  }
  return min == null ? null : usd(min * MILLION);
}

export type ModelFilter = 'all' | 'chat' | 'speech' | 'speakers';

export const MODEL_FILTERS: { id: ModelFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'chat', label: 'Chat' },
  { id: 'speech', label: 'Speech to text' },
  { id: 'speakers', label: 'Speakers' },
];

const isSpeakerModel = (task: string | null): boolean => !!task && task.toLowerCase().includes('speaker');

const RANK: Record<string, number> = { available: 0, busy: 1, saturated: 2, unavailable: 3 };

/** The models the table lists: by kind, then by a name search; those that can take a call first, as the Models page does. */
export function filterModels(cards: ModelCard[], filter: ModelFilter, query: string): ModelCard[] {
  const q = query.trim().toLowerCase();
  return cards
    .filter((c) => {
      const kind =
        filter === 'all' ||
        (filter === 'chat' && isChatModel(c.task)) ||
        (filter === 'speech' && isSpeechModel(c.task)) ||
        (filter === 'speakers' && isSpeakerModel(c.task));
      return kind && (!q || c.name.toLowerCase().includes(q));
    })
    .sort((a, b) => (RANK[a.capacity?.status] ?? 3) - (RANK[b.capacity?.status] ?? 3) || a.name.localeCompare(b.name));
}

const GB = 1000 ** 3;
const TB = 1000 ** 4;

/** "268 TB", "1.5 TB" or "850 GB": bytes as the board's stats row states them. */
export function formatBytes(bytes: number): string {
  if (bytes >= TB) return `${+(bytes / TB).toFixed(bytes >= 100 * TB ? 0 : 1)} TB`;
  return `${Math.round(bytes / GB)} GB`;
}

export interface Stat {
  value: string;
  label: string;
}

/**
 * The stats row under the hero, in the board's order. A figure the backend
 * names in `missing`, or does not send, is left out: never shown as 0.
 */
export function clusterStats(s: ClusterSummary | null): Stat[] {
  if (!s) return [];
  const gone = new Set(s.missing ?? []);
  const have = (key: string, v: number | undefined): v is number => v != null && !gone.has(key);
  const out: Stat[] = [];
  if (have('models_available', s.models_available))
    out.push({ value: String(s.models_available), label: 'models available' });
  if (have('storage_free_bytes', s.storage_free_bytes))
    out.push({ value: formatBytes(s.storage_free_bytes), label: 'storage free now' });
  if (have('nodes', s.nodes)) out.push({ value: String(s.nodes), label: 'nodes in the cluster' });
  if (have('cache_nodes', s.cache_nodes)) out.push({ value: String(s.cache_nodes), label: 'cache nodes for delivery' });
  return out;
}

/** A page on the docs site; null without a docs URL (a build that sets none links the default docs). */
export function docsHref(base: string | undefined, path: string): string | null {
  return base ? `${base.replace(/\/+$/, '')}${path}` : null;
}
