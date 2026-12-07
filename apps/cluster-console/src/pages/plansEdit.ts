import type { AdminPlan, CapacitySettings, PlanLimits, PlanSettings, PlanTerms, StorageRedundancy } from '~/api/plans';
import type { SourceError } from '~/api/types';
import { bytes } from '~/format';

import { formFromTerms, givesLess, holders, termsDiff, termsFromForm } from './plansModel';

/**
 * The Plans board (canvas e0): every plan is a column the manager edits in
 * place, and the changes are saved together. This is the logic apart from
 * React: a column's draft, what it changes, and the check against the
 * cluster's capacity.
 */

/** One plan's column as the manager edits it. A blank field is left out of the plan. */
export interface Draft {
  fee: string;
  included: string;
  /** Requests at once for the whole account, all models together. */
  inference: string;
  /** A cap on each model under it (the limits' "*"). */
  perModel: string;
  storage: string;
  delivery: string;
  offered: boolean;
  /** Sell up to: blank is no cap. */
  cap: string;
  /** Where "Talk to us" goes, for a plan that isn't offered: blank is none. */
  contact: string;
}

export type Field = keyof Draft;

export function draftOf(p: AdminPlan): Draft {
  const f = formFromTerms(p);
  const star = p.limits.inference?.models?.['*']?.maxInFlight;
  return {
    fee: f.fee,
    included: p.included_cents ? f.included : '',
    inference: f.atOnce,
    perModel: star === undefined ? '' : `${star}`,
    storage: f.storage,
    delivery: f.delivery,
    offered: p.public,
    cap: p.for_sale === null ? '' : `${p.for_sale}`,
    contact: p.contact ?? '',
  };
}

/** An e-mail address, as the Payment Service takes it for a contact. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** What a column's draft changes: a new version for its terms, settings for the rest. */
export interface PlanChange {
  plan: AdminPlan;
  terms?: PlanTerms;
  settings?: PlanSettings;
  /** One line per change, as the unsaved-changes bar says it: "Pro: Requests per model 20 at once → 24 at once". */
  lines: string[];
  errors: Partial<Record<Field, string>>;
  /** The new terms cost more or give less. */
  less: boolean;
}

export function changeOf(p: AdminPlan, d: Draft): PlanChange {
  const base = formFromTerms(p);
  const others = base.models.filter((m) => m.pattern !== '*' && m.pattern !== '');
  const models = [...others, ...(d.perModel.trim() ? [{ pattern: '*', max: d.perModel }] : [])];
  const r = termsFromForm({
    fee: d.fee.trim() || '0',
    included: d.included.trim() || '0',
    atOnce: d.inference,
    models,
    storage: d.storage,
    delivery: d.delivery,
  });
  const out: PlanChange = { plan: p, lines: [], errors: {}, less: false };
  if ('errors' in r) {
    const e = r.errors;
    if (e.fee) out.errors.fee = e.fee;
    if (e.included) out.errors.included = e.included;
    if (e.storage) out.errors.storage = e.storage;
    if (e.delivery) out.errors.delivery = e.delivery;
    if (e.atOnce) out.errors.inference = e.atOnce;
    const star = e[`model${models.length - 1}`];
    if (star && d.perModel.trim()) out.errors.perModel = star;
  } else if (termsDiff(p, r.terms).length) {
    out.terms = r.terms;
    out.less = givesLess(p, r.terms);
    for (const x of termsDiff(p, r.terms)) out.lines.push(`${p.name}: ${x.what} ${x.from} → ${x.to}`);
  }

  const settings: PlanSettings = {};
  if (d.offered !== p.public) {
    settings.public = d.offered;
    out.lines.push(`${p.name}: ${d.offered ? 'shown in the Developer Console' : 'hidden from the Developer Console'}`);
  }
  const cap = d.cap.trim();
  if (cap && !/^\d+$/.test(cap)) out.errors.cap = 'A whole number, or blank for no limit.';
  else {
    const forSale = cap ? Number(cap) : null;
    if (forSale !== p.for_sale) {
      settings.for_sale = forSale;
      const say = (n: number | null) => (n === null ? 'no limit' : `${n}`);
      out.lines.push(`${p.name}: sell up to ${say(p.for_sale)} → ${say(forSale)}`);
    }
  }
  const contact = d.contact.trim();
  if (contact && (contact.length > 254 || !EMAIL.test(contact)))
    out.errors.contact = 'An e-mail address, or blank for none.';
  else if (contact !== (p.contact ?? '')) {
    settings.contact = contact || null;
    out.lines.push(
      contact ? `${p.name}: “Talk to us” goes to ${contact}` : `${p.name}: no “Talk to us” in the Developer Console`,
    );
  }
  if (Object.keys(settings).length) out.settings = settings;
  return out;
}

export const dirty = (c: PlanChange) => !!c.terms || !!c.settings;

/**
 * The plan was changed by someone else since the manager began editing its
 * column (`base`, the plan then): a new version, or settings that differ.
 * Saving then would publish the old values of the fields the manager did not
 * touch and undo that change.
 */
export function changedSince(base: AdminPlan, fresh: AdminPlan): boolean {
  return (
    fresh.version !== base.version ||
    fresh.name !== base.name ||
    fresh.public !== base.public ||
    fresh.for_sale !== base.for_sale ||
    (fresh.contact ?? null) !== (base.contact ?? null) ||
    (fresh.retired_at ?? null) !== (base.retired_at ?? null)
  );
}

/** The manager's edits (the fields that differ from `base`) on top of the plan as it is now. */
export function rebase(d: Draft, base: AdminPlan, fresh: AdminPlan): Draft {
  const was = draftOf(base);
  const out = draftOf(fresh);
  for (const f of Object.keys(d) as Field[]) if (d[f] !== was[f]) (out as Record<Field, string | boolean>)[f] = d[f];
  return out;
}

// ------------------------------------------------------------ capacity

/** What the plans sell is checked against this share of capacity by default (nothing is reserved). */
export const SELL_UP_TO = 150;
/**
 * Without /capacity (a console backend before it): each byte is taken to use 3
 * of disk, as erasure coding 16 of 48 does on devnet.
 */
export const DISK_COPIES = 3;

/** The storage capacity the quotas are checked against, and how it was found. */
export interface StorageFigure {
  /** User bytes; null when not known. */
  bytes: number | null;
  /** "setting" and "nodes" as /capacity says; "copies": the disk ÷ DISK_COPIES without /capacity. */
  source: 'setting' | 'nodes' | 'copies';
  disk: number | null;
  redundancy: StorageRedundancy | null;
}

/** /capacity's storage, or without it the disk ÷ DISK_COPIES. */
export function storageFigure(caps: CapacitySettings | null, disk: number | null): StorageFigure {
  if (caps) {
    const s = caps.storage;
    return { bytes: s.capacity_bytes, source: s.source, disk: s.disk_bytes, redundancy: s.redundancy };
  }
  return { bytes: disk === null ? null : disk / DISK_COPIES, source: 'copies', disk, redundancy: null };
}

/** Where a known storage capacity comes from, for the caption under the check. */
export function storageHow(f: StorageFigure): string {
  const r = f.redundancy;
  switch (f.source) {
    case 'setting':
      return 'set in the console backend (STORAGE_CAPACITY_BYTES)';
    case 'nodes':
      return r
        ? `= ${bytes(f.disk)} of disk × ${r.ec_required}/${r.ec_total} (erasure coding on chain); the disk's other uses are not taken off`
        : `from ${bytes(f.disk)} of disk`;
    case 'copies':
      return `≈ ${bytes(f.disk)} of disk ÷ ${DISK_COPIES} copies (this console backend serves no storage capacity)`;
  }
}

/** A cap's pattern as the gateway reads it: "*" any run of characters (slashes too), "?" any one. */
const globRe = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  );
const isGlob = (pattern: string) => /[*?]/.test(pattern);

/**
 * A plan's cap on one served instance, resolved as the gateway does
 * (inference-gateway limits/profiles.go): its exact id, its exact name, then
 * the patterns longest first ("*" last), each tried on the id and the name.
 */
function capFor(ms: Record<string, { maxInFlight: number }>, name: string, id: string | null): number | undefined {
  if (id !== null && ms[id]) return ms[id].maxInFlight;
  if (ms[name]) return ms[name].maxInFlight;
  const globs = Object.keys(ms)
    .filter(isGlob)
    .sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
  for (const g of globs) {
    const re = globRe(g);
    if ((id !== null && re.test(id)) || re.test(name)) return ms[g].maxInFlight;
  }
  return undefined;
}

/**
 * A plan's cap on a model. The gateway resolves a cap for each id the model
 * is served as and counts an account's requests per id, so a model served as
 * two ids takes its cap on each: the caps add up. An id no cap matches leaves
 * the model to the whole account's limit. By its name when no node serves it.
 */
function modelCap(l: PlanLimits, model: string, ids: string[]): number | undefined {
  const ms = l.inference?.models;
  if (!ms) return undefined;
  if (!ids.length) return capFor(ms, model, null);
  let sum = 0;
  for (const id of ids) {
    const cap = capFor(ms, model, id);
    if (cap === undefined) return undefined;
    sum += cap;
  }
  return sum;
}

/**
 * The most requests at once one account on the plan can put on a model: its
 * whole-account limit, or its cap on that model if lower.
 */
export function limitFor(l: PlanLimits, model: string, ids: string[] = []): number | undefined {
  const caps = [l.inference_max_in_flight, modelCap(l, model, ids)].filter((n): n is number => n !== undefined);
  return caps.length ? Math.min(...caps) : undefined;
}

/** A model the plans are checked against. */
export interface CapacityRow {
  model: string;
  ids: string[];
  capacity: number | null;
  source: 'nodes' | 'setting';
  /** What the ready nodes report now. */
  nodes: number | null;
  /** False: a setting no node serves. Null: not known, the resource manager did not answer. */
  served: boolean | null;
}

/**
 * The models to check and each one's capacity. The console backend's
 * /capacity gives them: what each model's nodes serve, unless the manager
 * overrides it. A backend before it (404) leaves the nodes' ceilings from
 * /inference, grouped by model name as the backend does.
 */
export function capacityModels(
  nodes: { model: string; bucket: string; version: string; ceiling: number | null }[] | null,
  settings: CapacitySettings | null,
): CapacityRow[] | null {
  if (settings) {
    const unknown = capacityGaps(settings).models !== null;
    return settings.models.map((m) => ({ ...m, ids: m.ids ?? [], served: unknown ? null : m.served }));
  }
  if (!nodes) return null;
  const by = new Map<string, CapacityRow>();
  for (const n of nodes) {
    const row = by.get(n.model) ?? {
      model: n.model,
      ids: [],
      capacity: null,
      source: 'nodes',
      nodes: null,
      served: true,
    };
    row.ids.push(`${n.bucket}/${n.model}/${n.version}`);
    if (n.ceiling) row.nodes = (row.nodes ?? 0) + n.ceiling;
    row.capacity = row.nodes;
    by.set(n.model, row);
  }
  return [...by.values()].sort((a, b) => (a.model < b.model ? -1 : a.model > b.model ? 1 : 0));
}

/**
 * What /capacity could not read. Models: the resource manager did not answer,
 * so the models only the nodes report are missing from the check. Disk: no
 * figure, with the source that did not answer when /capacity names it.
 */
export function capacityGaps(s: CapacitySettings): { models: SourceError | null; disk: SourceError | null } {
  const models = s.missing.find((m) => m.source.startsWith('resource-manager')) ?? null;
  const st = s.storage;
  let disk: SourceError | null = null;
  if (st.capacity_bytes === null) {
    if (st.disk_bytes === null) {
      disk = s.missing.find((m) => m.source.includes('storage_total')) ??
        s.missing.find((m) => m.source.includes('storage')) ?? {
          source: 'console backend',
          detail: 'It served no figure for the storage disk.',
        };
    } else if (st.redundancy === null) {
      disk = s.missing.find((m) => m.source.startsWith('blockchain')) ?? {
        source: 'console backend',
        detail: "It served no erasure coding for the cluster, so the disk's capacity in user bytes is not known.",
      };
    } else {
      disk = {
        source: 'blockchain',
        detail:
          'The cluster sets no erasure coding, so the storage capacity cannot be estimated from the disk: set STORAGE_CAPACITY_BYTES in the console backend.',
      };
    }
  }
  return { models, disk };
}

/** Free is best effort: a public plan with no fee is not counted against capacity. */
export const counted = (p: AdminPlan) => !(p.public && p.fee_cents === 0);

export interface Load {
  name: string;
  /** What the counted plans' accounts may take at once (requests, or GB of quota). */
  sold: number;
  /** Null: not known (no ready replica reports one, or the disk was not read). */
  capacity: number | null;
  /** sold ÷ capacity, in percent. */
  share: number | null;
  over: boolean;
}

export interface CapacityCheck {
  models: Load[];
  /** Storage quotas against the storage capacity (user bytes), in GB. */
  storage: Load | null;
  /**
   * Counted plans that leave a model with no limit (no whole-account number
   * and no cap that reaches it), so cannot be counted on it: it adds 0 there.
   */
  unlimited: string[];
  /** Per counted plan: how many more accounts fit, and what stops them first. */
  fits: Record<string, { n: number; by: string } | null>;
}

/**
 * "If every paying customer ran all they may on one model at once": for each
 * model, the counted plans' accounts × their limit on it, against the model's
 * capacity; and their storage quotas against the storage capacity. A check for the
 * manager, not a rule.
 */
export function capacityCheck(
  plans: AdminPlan[],
  models: Pick<CapacityRow, 'model' | 'capacity' | 'ids'>[],
  storageBytes: number | null,
  sellUpTo: number,
): CapacityCheck {
  const paying = plans.filter(counted);
  const share = (sold: number, capacity: number | null) => (capacity ? (sold / capacity) * 100 : null);
  const load = (name: string, sold: number, capacity: number | null): Load => {
    const s = share(sold, capacity);
    return { name, sold, capacity, share: s, over: s !== null && s > sellUpTo };
  };
  const out: CapacityCheck = {
    models: models.map((m) =>
      load(
        m.model,
        paying.reduce((n, p) => n + holders(p) * (limitFor(p.limits, m.model, m.ids) ?? 0), 0),
        m.capacity || null,
      ),
    ),
    storage:
      storageBytes === null
        ? null
        : load(
            'Storage quotas',
            paying.reduce((n, p) => n + holders(p) * (p.limits.storage_gb ?? 0), 0),
            storageBytes / 1e9,
          ),
    unlimited: paying
      .filter(
        (p) =>
          (p.limits.inference_max_in_flight === undefined && !p.limits.inference?.models) ||
          models.some((m) => limitFor(p.limits, m.model, m.ids) === undefined),
      )
      .map((p) => p.name),
    fits: {},
  };
  const room = (l: Load) => (l.capacity === null ? null : (sellUpTo / 100) * l.capacity - l.sold);
  for (const p of paying) {
    let best: { n: number; by: string } | null = null;
    const consider = (by: string, left: number | null, each: number | undefined) => {
      if (left === null || !each) return;
      const n = Math.max(0, Math.floor(left / each));
      if (!best || n < best.n) best = { n, by };
    };
    out.models.forEach((m, i) => consider(m.name, room(m), limitFor(p.limits, m.name, models[i].ids)));
    if (out.storage) consider('storage', room(out.storage), p.limits.storage_gb);
    out.fits[p.id] = best;
  }
  return out;
}
