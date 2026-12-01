import { ApiError } from '../api/client';
import type { CloudConfig, CloudHost, CloudOffer, CloudProvider, HostStatus } from '~/api/cloud';
import type { NodeRow } from '~/pages/inferenceNodes';

/** Pure helpers for cloud hosts: time left, cost, status words, and merging hosts into the node rows. */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** Milliseconds until the host auto-stops; 0 once past, null when the time is not a date. */
export function timeLeftMs(expiresAt: string | null | undefined, now: number): number | null {
  const t = expiresAt ? Date.parse(expiresAt) : NaN;
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

/** "1h 12m", "45m", "under 1m"; "now" at 0; "—" when unknown. */
export function formatTimeLeft(ms: number | null): string {
  if (ms === null) return '—';
  if (ms <= 0) return 'now';
  const m = Math.floor(ms / MINUTE);
  if (m < 1) return 'under 1m';
  const h = Math.floor(m / 60);
  return h > 0 ? (m % 60 > 0 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`;
}

/** "51 min", "1 h 05": a span of minutes in the chips of the status cell. */
export function minutesWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** The choices of the Extend dialog, in minutes. */
export const EXTEND_CHOICES = [30, 60, 120];
export const EXTEND_DEFAULT = 60;

/** Whether the host may run `minutes` more: what is left of its time plus the extension stays within the cap. No cap allows any. */
export function canExtendBy(minutes: number, leftMs: number | null, maxMinutes: number | undefined): boolean {
  if (!maxMinutes || maxMinutes <= 0) return true;
  return (leftMs ?? 0) / MINUTE + minutes <= maxMinutes;
}

/** "18:42", the clock time of a later moment, in the viewer's zone. */
export const clockTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

/** "Balance $286 · ≈ 20 h at this price", "GPU quota 8 · 0 in use"; null when the account says nothing. */
export function accountLine(p: Pick<CloudProvider, 'account'> | undefined, pricePerHour: number | null): string | null {
  const a = p?.account;
  if (!a) return null;
  const parts: string[] = [];
  if (a.balance_usd !== undefined) {
    const bal = `Balance $${Math.round(a.balance_usd).toLocaleString('en-US')}`;
    parts.push(
      pricePerHour && pricePerHour > 0 ? `${bal} · ≈ ${Math.floor(a.balance_usd / pricePerHour)} h at this price` : bal,
    );
  }
  if (a.quota_gpus !== undefined) {
    parts.push(`GPU quota ${a.quota_gpus}${a.gpus_in_use !== undefined ? ` · ${a.gpus_in_use} in use` : ''}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** The auto-stop chip turns to warning under this many minutes, and Extend becomes the primary action. */
export const LOW_MINUTES = 10;

/** "$1.84": money to the cent; a price under 10 cents shows a third digit so it does not read as zero. */
export function money(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `$${v < 0.1 && v > 0 ? v.toFixed(3) : v.toFixed(2)}`;
}

/** What `minutes` of a machine costs at the hourly price. */
export const estimateCost = (pricePerHour: number, minutes: number) => (pricePerHour * minutes) / 60;

/** "1 h", "90 min", "2 h". */
export function ttlLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
}

const TTL_CHOICES = [60, 120, 240];

/** The auto-stop choices: 1, 2 and 4 h up to the cap, plus the configured default if it is not one of them. */
export function ttlOptions(maxMinutes: number | undefined, defaultMinutes: number | undefined): number[] {
  const max = maxMinutes && maxMinutes > 0 ? maxMinutes : Infinity;
  const set = new Set(TTL_CHOICES.filter((m) => m <= max));
  if (defaultMinutes && defaultMinutes > 0 && defaultMinutes <= max) set.add(defaultMinutes);
  if (set.size === 0 && Number.isFinite(max)) set.add(max);
  return [...set].sort((a, b) => a - b);
}

/** The option the form starts on: the configured default when offered, else the nearest below it, else the first. */
export function initialTtl(options: readonly number[], defaultMinutes: number | undefined): number {
  if (defaultMinutes && options.includes(defaultMinutes)) return defaultMinutes;
  const below = options.filter((m) => m <= (defaultMinutes ?? 0));
  return below.length > 0 ? below[below.length - 1] : (options[0] ?? 60);
}

const TRANSITIONAL: ReadonlySet<HostStatus> = new Set(['provisioning', 'booting', 'stopping']);

/** A host that is changing: its status will move on its own, so the console reads again every 10 s. A running host whose node has not reported yet counts. */
export function isTransitional(h: Pick<CloudHost, 'status' | 'node_id'>): boolean {
  return TRANSITIONAL.has(h.status) || (h.status === 'running' && !h.node_id);
}

export const anyTransitional = (hosts: readonly Pick<CloudHost, 'status' | 'node_id'>[] | null | undefined) =>
  !!hosts?.some(isTransitional);

/** Whether the host can be extended or stopped now. */
export const canExtend = (h: Pick<CloudHost, 'status'>) =>
  h.status === 'provisioning' || h.status === 'booting' || h.status === 'running';
export const canStop = (h: Pick<CloudHost, 'status'>) => h.status !== 'stopping' && h.status !== 'stopped';
/** A stopped host can start again; a stopped or failed one can be removed from the list. */
export const canStart = (h: Pick<CloudHost, 'status'>) => h.status === 'stopped';
export const canRemove = (h: Pick<CloudHost, 'status'>) => h.status === 'stopped' || h.status === 'failed';

/** The pricing tier of an offer: Verda's spot offers end in ":spot", every other offer is on-demand. */
export const isSpot = (offerId: string) => offerId.endsWith(':spot');

/** "Spot · $14.23/h": the tier and the rate, the chip under the provider's name. */
export const tierChip = (h: Pick<CloudHost, 'offer_id' | 'price_per_hour'>) =>
  `${isSpot(h.offer_id) ? 'Spot' : 'On-demand'} · ${money(h.price_per_hour)}/h`;

/** The on-demand offer of the host's own provider to start a spot host on, or null when it is on-demand already or the provider does not offer it. */
export function onDemandOffer(
  providers: readonly CloudProvider[] | undefined,
  h: Pick<CloudHost, 'provider' | 'offer_id'>,
): CloudOffer | null {
  if (!isSpot(h.offer_id)) return null;
  const id = h.offer_id.slice(0, -':spot'.length);
  return providers?.find((p) => p.id === h.provider)?.offers.find((o) => o.id === id) ?? null;
}

/** The chip under a host's status: time to auto-stop and cost while it runs, what it cost once stopped. */
export function statusChip(
  h: Pick<CloudHost, 'status' | 'expires_at' | 'total_cost' | 'cost_so_far' | 'ran_minutes'>,
  now: number,
): { text: string; warn: boolean; clock: boolean } | null {
  if (h.status === 'stopped') {
    return { text: `Ran ${minutesWords(h.ran_minutes)} · ${money(h.total_cost)}`, warn: false, clock: false };
  }
  if (!canExtend(h)) return null;
  const left = timeLeftMs(h.expires_at, now);
  const text = `${left === null ? '—' : minutesWords(Math.ceil(left / MINUTE))} · ${money(h.cost_so_far)}`;
  return { text, warn: left !== null && left < LOW_MINUTES * MINUTE, clock: true };
}

/** The address under a host's name: its public IP, or what is known while it has none. */
export function hostAddress(h: Pick<CloudHost, 'endpoint' | 'status'>): string | null {
  if (h.endpoint) {
    try {
      return new URL(h.endpoint).hostname;
    } catch {
      return h.endpoint;
    }
  }
  return h.status === 'provisioning' || h.status === 'booting' || h.status === 'running' ? 'Assigning address' : null;
}

/** The host's status in words; a running host joins the cluster when its node reports. */
export function hostStatusWords(h: Pick<CloudHost, 'status' | 'node_id'>, joined: boolean): string {
  switch (h.status) {
    case 'provisioning':
      return 'Provisioning';
    case 'booting':
      return 'Booting';
    case 'running':
      return joined ? 'Up' : 'Booting';
    case 'stopping':
      return 'Stopping';
    case 'stopped':
      return 'Stopped';
    case 'failed':
      return 'Failed';
  }
}

export function hostTone(
  h: Pick<CloudHost, 'status'>,
  joined: boolean,
): 'neutral' | 'primary' | 'success' | 'warning' | 'danger' {
  switch (h.status) {
    case 'running':
      return joined ? 'success' : 'primary';
    case 'failed':
      return 'danger';
    case 'stopped':
      return 'neutral';
    default:
      return 'warning';
  }
}

export const providerName = (providers: readonly CloudProvider[] | undefined, id: string): string =>
  providers?.find((p) => p.id === id)?.name ?? id;

/**
 * The provider of an Inference nodes row, as a person reads it: the display
 * name from `GET /cloud` for the id the node reports ("verda" -> "Verda") or
 * the cloud host's own provider; the id when the config has no such provider.
 */
export function rowProviderName(
  providers: readonly CloudProvider[] | undefined,
  row: { provider: string | null; cloud?: Pick<CloudHost, 'provider'> | null },
): string | null {
  const id = row.provider ?? row.cloud?.provider ?? null;
  return id === null ? null : providerName(providers, id);
}

/** "1 × H100 · 80 GB", the offer's cards as the Inference nodes table words them. */
export const offerCards = (o: Pick<CloudOffer, 'gpu' | 'gpu_count' | 'vram_gb'>) =>
  `${o.gpu_count} × ${o.gpu} ${o.vram_gb}GB`;

/**
 * Cloud hosts in the Inference nodes rows. A host whose `node_id` matches a
 * row is merged into it (`cloud`); the rest become pending rows, newest first,
 * on top: they are what a manager just started. A stopped host stays: it is
 * merged into the row of its node (same node id), or listed like a pending one.
 */
export function mergeHosts(rows: readonly NodeRow[], hosts: readonly CloudHost[] | null | undefined): NodeRow[] {
  const shown = hosts ?? [];
  const byNode = new Map<string, CloudHost>();
  for (const h of shown) if (h.node_id) byNode.set(h.node_id, h);
  const joined = new Set<string>();
  const merged = rows.map((r) => {
    const h = byNode.get(r.key);
    if (!h) return r;
    joined.add(h.id);
    return { ...r, cloud: h };
  });
  const pending = shown
    .filter((h) => !joined.has(h.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
    .map(
      (h): NodeRow => ({
        key: `cloud:${h.id}`,
        name: h.name,
        sub: null,
        provider: null,
        cards: h.label,
        remote: false,
        managed: false,
        up: null,
        version: null,
        lastSeen: null,
        instances: [],
        gpus: [],
        cloud: h,
        pending: true,
      }),
    );
  return [...pending, ...merged];
}

/** Whether a config asks the console to show cloud hosts at all. */
export const cloudEnabled = (c: CloudConfig | null | undefined): c is CloudConfig & { enabled: true } =>
  c?.enabled === true;

/** What each backend error code says and what to do, in words. */
const CLOUD_CODES: Record<string, { title: string; hint?: string }> = {
  host_limit: { title: 'Host limit reached', hint: 'Stop a host, or wait for one to expire, then try again.' },
  no_free_key: {
    title: 'No node key is free',
    hint: 'Every key in the pool is on a live host. Stop a host first.',
  },
  ttl_at_max: { title: 'Already at the longest auto-stop', hint: 'This host cannot be extended further.' },
  offer_not_allowed: { title: 'This machine is not allowed on this cluster', hint: 'Choose another machine.' },
  provider_error: { title: 'The cloud provider returned an error' },
  no_capacity: {
    title: 'No capacity right now',
    hint: 'The provider has no free machine of this kind. Try on-demand, or another provider.',
  },
  host_stopped: { title: 'This host is stopped', hint: 'Start it again first.' },
  host_not_stopped: { title: 'This host is not stopped', hint: 'It is already starting or running.' },
  host_not_removable: { title: 'Only a stopped or failed host can be removed', hint: 'Stop it first.' },
  key_released: {
    title: 'Its node key now belongs to another host',
    hint: 'This machine cannot start again. Remove it and add a new host.',
  },
  key_in_use: { title: 'Its node key is in use by another host', hint: 'Stop that host first.' },
  offer_locked: { title: 'A stopped machine keeps its shape', hint: 'Start it as it is, or remove it and add a host.' },
  state_write_failed: { title: 'The backend could not save the host’s state', hint: 'Nothing was changed. Try again.' },
};

/**
 * An error from a cloud call, in words: by the backend's `code` when it has
 * one of ours, else by status (the limit 409, the provider being down 503).
 * The backend's own message follows as the detail.
 */
export function describeCloudError(e: unknown): { title: string; detail?: string } {
  if (!(e instanceof ApiError)) return { title: e instanceof Error ? e.message : String(e) };
  const known = CLOUD_CODES[e.code];
  if (known) return { title: known.title, detail: [known.hint, e.message].filter(Boolean).join(' ') || undefined };
  switch (e.status) {
    case 409:
      return { title: 'The host cannot do that now', detail: e.message };
    case 503:
      return { title: 'The cloud provider is not available', detail: e.message };
    case 400:
      return { title: 'The backend refused this request', detail: e.message };
  }
  return { title: e.message };
}

/**
 * The hosts to show after a read: the new list, plus the earlier hosts of any
 * provider whose list failed this time (the backend leaves them out; they did
 * not stop).
 */
export function keepFailedProviders(
  previous: readonly CloudHost[],
  next: readonly CloudHost[],
  errors: Record<string, string> | undefined,
): CloudHost[] {
  const failed = new Set(Object.keys(errors ?? {}));
  if (failed.size === 0) return [...next];
  const have = new Set(next.map((h) => h.id));
  return [...next, ...previous.filter((h) => failed.has(h.provider) && !have.has(h.id))];
}

/** One line per provider whose hosts could not be read: "Couldn't read hosts from Zettabyte: …". */
export function hostErrorLines(
  errors: Record<string, string> | undefined,
  providers: readonly CloudProvider[] | undefined,
): string[] {
  return Object.entries(errors ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, why]) => `Couldn’t read hosts from ${providerName(providers, id)}: ${why}`);
}

/** "Offers unavailable: <error>" for a provider whose offers could not be read; null when they could. */
export const offersUnavailable = (p: Pick<CloudProvider, 'error'> | undefined): string | null =>
  p?.error ? `Offers unavailable: ${p.error}` : null;

/** The models a host preloads, as "name version, name version"; "None" when there are none. */
export function preloadWords(preload: CloudHost['preload']): string {
  const names = (preload ?? []).map((p) => {
    const m = 'model' in p ? p.model : p;
    return `${m.name} ${m.version}`;
  });
  return names.length > 0 ? names.join(', ') : 'None';
}
