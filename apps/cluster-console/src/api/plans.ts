import type { PaymentApi } from './payment';

/**
 * The cluster's plan catalogue (M15): the Payment Service's `/v1/admin/plans…`,
 * called with the cluster manager's delegation token (api/payment.ts).
 */

/** One model pattern's limit, in the inference gateway's profile format. */
export interface ModelLimit {
  maxInFlight: number;
}

export interface PlanLimits {
  /** Requests at once for the whole account, across all its models and keys. */
  inference_max_in_flight?: number;
  /** A cap per model under that, in the inference gateway's profile format. */
  inference?: { models: Record<string, ModelLimit> };
  storage_gb?: number;
  delivery_gb_month?: number;
}

/** What a version of a plan sets: its fee, its included use, its limits. */
export interface PlanTerms {
  fee_cents: number;
  period: 'month';
  included_cents: number;
  limits: PlanLimits;
}

/** A plan as the cluster manager sees it, at its current version. */
export interface AdminPlan extends PlanTerms {
  id: string;
  name: string;
  /** Offered to every account; a plan that isn't is agreed one to one. */
  public: boolean;
  version: number;
  /** How many accounts may be on it at once; null is no cap. */
  for_sale: number | null;
  retired_at: string | null;
  /** Where "Talk to us" goes for a plan agreed one to one; null: none, and the Developer Console doesn't show it. */
  contact: string | null;
  /** Accounts with this plan as their own now (not those on it as the default). */
  accounts: number;
  /** Of them, pinned to an older version. */
  pinned: number;
  /** The cluster's default plan: every account with no plan of its own is on it. */
  default: boolean;
  /** On the default plan only: the accounts on it without choosing it (0 elsewhere). */
  default_accounts: number;
}

export type ApplyTo = 'all' | 'new_accounts';

export interface NewPlan {
  id: string;
  name: string;
  public: boolean;
  for_sale: number | null;
  terms: PlanTerms;
}

/** A plan's own settings, apart from its terms; only what is present changes. */
export interface PlanSettings {
  name?: string;
  public?: boolean;
  /** null: no cap. */
  for_sale?: number | null;
  /** null: no "Talk to us". */
  contact?: string | null;
  retired?: boolean;
  /**
   * With retired: retire it though accounts are on it (or move to it); they
   * keep it and its fee until they move. Without, that is 409 plan_in_use.
   */
  force?: boolean;
}

/** Every change carries an Idempotency-Key: one per change, held across retries. */
const once = (key: string) => ({ 'Idempotency-Key': key });

const plan = (id: string) => `/v1/admin/plans/${encodeURIComponent(id)}`;

export const plansApi = (api: PaymentApi) => ({
  list: (signal?: AbortSignal) => api.get<{ plans: AdminPlan[] }>('/v1/admin/plans', signal),
  update: (id: string, s: PlanSettings, key: string) => api.patch<AdminPlan>(plan(id), s, once(key)),
  create: (p: NewPlan, key: string) =>
    api.post<PlanTerms & { id: string; name: string }>('/v1/admin/plans', p, once(key)),
  publish: (id: string, terms: PlanTerms, applyTo: ApplyTo, key: string) =>
    api.post<{ version: number; pinned: number; moving: number; at?: string }>(
      `${plan(id)}/versions`,
      { terms, apply_to: applyTo },
      once(key),
    ),
  unpin: (id: string, key: string) => api.post<{ accounts: number; at: string }>(`${plan(id)}/unpin`, {}, once(key)),
});

/** One model's capacity, requests at once (console backend, GET /capacity). */
export interface CapacityModel {
  /** The bare name, as the nodes serve it and a plan's cap names it. */
  model: string;
  /** The served instances, "bucket/name/version". */
  ids: string[];
  /** What the plans are checked against; null when not known. */
  capacity: number | null;
  /** "nodes": the ready nodes' ceilings now; "setting": the console backend's override. */
  source: 'nodes' | 'setting';
  /** The ready nodes' ceilings now; null when no ready node reports one. */
  nodes: number | null;
  /** False for a setting no node serves. */
  served: boolean;
}

/** How the cluster stores what users upload (its props on chain). */
export interface StorageRedundancy {
  /** Erasure coding: any ec_required of ec_total pieces rebuild the data. */
  ec_required: number;
  ec_total: number;
  replication_total: number;
}

/**
 * The cluster's selling settings (console backend, GET /capacity): each
 * model's capacity (what its nodes serve, unless the manager overrides it),
 * how far past capacity the plans may sell (models and storage), and the
 * storage capacity.
 */
export interface CapacitySettings {
  overcommit_percent: number;
  models: CapacityModel[];
  storage: {
    /**
     * User bytes, what the storage quotas are checked against: the console
     * backend's setting, else the raw disk × ec_required / ec_total. Null when
     * neither is known.
     */
    capacity_bytes: number | null;
    /** "setting": the console backend's figure; "nodes": the estimate. */
    source: 'nodes' | 'setting';
    /** The storage nodes' raw disk. */
    disk_bytes: number | null;
    /** Null when the blockchain was not read. */
    redundancy: StorageRedundancy | null;
  };
  missing: { source: string; detail: string }[];
  read_at: string;
}
