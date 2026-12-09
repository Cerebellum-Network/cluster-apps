import { ApiError } from '../api/client';
import type {
  CloudConfig,
  CloudHost,
  CloudOffer,
  CloudProvider,
  CloudVolume,
  HostAction,
  HostStatus,
  OfferWeights,
  VolumeAction,
} from '~/api/cloud';

/** Pure helpers for cloud hosts: time left, cost, status words, and what the operator's errors say. */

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

/** Whether the operator lists `action` for the host. A host without `actions` (an older operator) allows none. */
export const hasAction = (h: Pick<CloudHost, 'actions'>, action: HostAction): boolean =>
  h.actions?.includes(action) ?? false;

/** A host that is up or on its way, and so has a time left. */
const isLive = (h: Pick<CloudHost, 'status'>) =>
  h.status === 'provisioning' || h.status === 'booting' || h.status === 'running';

/** "$14.23/h": the host's rate, the chip under its name. */
export const rateChip = (h: Pick<CloudHost, 'price_per_hour'>) =>
  h.price_per_hour > 0 ? `${money(h.price_per_hour)}/h` : '—';

/** "4 × H200 · 1128 GB VRAM": the GPU line of an offer card. Zero count or zero VRAM is unknown and left out; null when nothing is known. */
export function gpuLine(o: Pick<CloudOffer, 'gpu' | 'gpu_count' | 'vram_gb'>): string | null {
  const gpus = o.gpu_count > 0 ? [o.gpu_count, o.gpu].filter(Boolean).join(' × ') : '';
  const vram = o.vram_gb > 0 ? `${o.vram_gb} GB VRAM` : '';
  return [gpus, vram].filter(Boolean).join(' · ') || null;
}

/** Whether to tag the offer "spot": it is spot and its label does not already say so. */
export const showSpotTag = (o: Pick<CloudOffer, 'spot' | 'label'>): boolean => !!o.spot && !/\bspot\b/i.test(o.label);

/** The chip under a host's status: time to auto-stop and cost while it runs, what it cost once stopped. */
export function statusChip(
  h: Pick<CloudHost, 'status' | 'expires_at' | 'total_cost' | 'cost_so_far' | 'ran_minutes'>,
  now: number,
): { text: string; warn: boolean; clock: boolean } | null {
  if (h.status === 'stopped') {
    return { text: `Ran ${minutesWords(h.ran_minutes)} · ${money(h.total_cost)}`, warn: false, clock: false };
  }
  if (!isLive(h)) return null;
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

/** "1 × H100 · 80 GB", the offer's cards as the Inference nodes table words them. */
export const offerCards = (o: Pick<CloudOffer, 'gpu' | 'gpu_count' | 'vram_gb'>) =>
  `${o.gpu_count} × ${o.gpu} ${o.vram_gb}GB`;

/** Whether a config asks the console to show cloud hosts at all. */
export const cloudEnabled = (c: CloudConfig | null | undefined): c is CloudConfig & { enabled: true } =>
  c?.enabled === true;

/** What each backend error code says and what to do, in words. */
const CLOUD_CODES: Record<string, { title: string; hint?: string }> = {
  host_limit: { title: 'Host limit reached', hint: 'Remove a host, or wait for one to expire, then try again.' },
  no_free_key: {
    title: 'No node key is free',
    hint: 'Every key in the pool is on a live host. Remove a host first.',
  },
  ttl_at_max: { title: 'Already at the longest run time', hint: 'This host cannot be extended further.' },
  offer_not_allowed: { title: 'This machine is not allowed on this cluster', hint: 'Choose another machine.' },
  provider_error: { title: 'The cloud provider returned an error' },
  no_capacity: {
    title: 'No capacity right now',
    hint: 'The provider has no free machine of this kind. Try another machine or provider.',
  },
  not_supported: { title: 'This cloud does not support that', hint: 'Use the actions the item lists.' },
  volume_held: {
    title: 'The weights volume is in use',
    hint: 'Another host has it. Start that host again or remove it first.',
  },
  volume_attached: { title: 'The weights volume is attached to a host', hint: 'Remove that host first.' },
  volume_configured: {
    title: 'Machines are set to use this weights volume',
    hint: 'Ask the cluster team to change the operator setup first.',
  },
  host_stopped: { title: 'This host is stopped', hint: 'Start it first.' },
  host_not_stopped: { title: 'This host is not stopped', hint: 'It is already starting or running.' },
  host_not_removable: {
    title: 'This host cannot be removed now',
    hint: 'Wait until it finishes changing, then try again.',
  },
  key_released: {
    title: 'Its node key now belongs to another host',
    hint: 'This machine cannot start. Remove it and add a new host.',
  },
  key_in_use: { title: 'Its node key is in use by another host', hint: 'Remove that host first.' },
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

/** The offer's hourly price, or null when the operator does not know it (it sends 0). */
export const knownPrice = (o: Pick<CloudOffer, 'price_per_hour'> | null | undefined): number | null =>
  o && o.price_per_hour > 0 ? o.price_per_hour : null;

/** Whether the offer can be rented now. An older operator that sends no flag lists only what is rentable. */
export const isRentable = (o: Pick<CloudOffer, 'available'>): boolean => o.available !== false;

/** The machine to begin with: the first offer that can be rented. */
export function defaultOffer(p: Pick<CloudProvider, 'offers'> | undefined): CloudOffer | null {
  return (p?.offers ?? []).find(isRentable) ?? null;
}

/** Why a machine cannot be rented, in a capital-first sentence: "Out of capacity". */
export function unavailableWords(o: Pick<CloudOffer, 'available' | 'unavailable_reason'>): string | null {
  if (isRentable(o)) return null;
  const why = o.unavailable_reason?.trim() || 'not available right now';
  return why.charAt(0).toUpperCase() + why.slice(1);
}

/** How a host of the offer starts: "Warm start", "Cold start", "Start time unknown"; null from an older operator. */
export function startWords(w: Pick<OfferWeights, 'start'> | undefined): string | null {
  switch (w?.start) {
    case 'warm':
      return 'Warm start';
    case 'cold':
      return 'Cold start';
    case 'unknown':
      return 'Start time unknown';
  }
  return null;
}

/** The line under the badge: what is already on the weights volume, or that the weights download. */
export function weightsNote(w: OfferWeights | undefined): string | null {
  if (!w) return null;
  if (!w.volume) return 'No weights volume: models download at start.';
  const names = w.models.map((m) => m.name);
  return names.length > 0 ? `On its weights volume: ${names.join(', ')}.` : 'Weights volume with no known models.';
}

/** Whether the volume allows the action. A volume without `actions` (an older operator) allows none. */
export const volumeAllows = (v: Pick<CloudVolume, 'actions'>, a: VolumeAction): boolean =>
  v.actions?.includes(a) ?? false;

/** "100 GB", "1.5 TB". */
export function gbWords(gb: number): string {
  return gb >= 1000 ? `${Number((gb / 1000).toFixed(1))} TB` : `${gb} GB`;
}

/** "120 of 500 GB used" when the cloud says how much is used, else "500 GB". */
export function sizeWords(v: Pick<CloudVolume, 'size_gb' | 'used_gb'>): string {
  return v.used_gb === undefined ? gbWords(v.size_gb) : `${gbWords(v.used_gb)} of ${gbWords(v.size_gb)} used`;
}
