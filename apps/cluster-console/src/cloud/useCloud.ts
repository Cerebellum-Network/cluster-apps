import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getCloud, getHosts, type CloudConfig, type CloudHost } from '~/api/cloud';
import { ApiError, type ConsoleApi } from '~/api/client';

import { anyTransitional, cloudEnabled, keepFailedProviders } from './hosts';

export const TRANSITION_POLL_MS = 10_000;
const SETTLED_POLL_MS = 60_000;
const NOW_MS = 15_000;

/** The last start that did not work: shown as a danger chip in the host's status cell and as a toast. */
export interface HostNotice {
  hostId: string;
  title: string;
  /** The backend's full message. */
  detail?: string;
  /** No capacity at the provider: the toast offers on-demand and Add host. */
  capacity: boolean;
}

export interface Cloud {
  /** The client of the operator these hosts belong to. */
  api: ConsoleApi;
  /** The config when the operator has cloud hosts; null hides the feature (disabled, not a member, or an older operator). */
  config: (CloudConfig & { enabled: true }) | null;
  /** The config has been read (it may still be null: nothing to show). */
  ready: boolean;
  hosts: CloudHost[];
  /** The first read of the hosts has finished (it may have failed), so an empty list is real. */
  hostsLoaded: boolean;
  /** Providers whose hosts could not be listed, with why; their last known hosts stay in `hosts`. */
  hostErrors: Record<string, string>;
  /** A clock for the time to auto-stop, ticking while there are hosts. */
  now: number;
  refresh: () => void;
  notice: HostNotice | null;
  setNotice: (n: HostNotice | null) => void;
  /** Hosts Remove was pressed on and the operator still lists (it deletes the machine first), as they were then. */
  removing: Record<string, CloudHost>;
  markRemoving: (h: CloudHost) => void;
}

/**
 * One operator's cloud config once, then the hosts: every 10 s while any host is
 * changing (provisioning, booting, stopping, or running without its node), every
 * minute otherwise. A config that cannot be read hides the feature, as
 * `enabled: false` does; a failed hosts read keeps the last hosts.
 */
export function useCloud(api: ConsoleApi, onUnauthorized?: () => void): Cloud {
  // The latest handler, so a new one does not restart the reads.
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [config, setConfig] = useState<Cloud['config']>(null);
  const [ready, setReady] = useState(false);
  const [hosts, setHosts] = useState<CloudHost[]>([]);
  const [hostsLoaded, setHostsLoaded] = useState(false);
  const [hostErrors, setHostErrors] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<HostNotice | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [removing, setRemoving] = useState<Record<string, CloudHost>>({});
  const markRemoving = useCallback((h: CloudHost) => setRemoving((prev) => ({ ...prev, [h.id]: h })), []);

  useEffect(() => {
    const ctl = new AbortController();
    getCloud(api, ctl.signal)
      .then((c) => {
        if (ctl.signal.aborted) return;
        setConfig(cloudEnabled(c) ? c : null);
        setReady(true);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        if (e instanceof ApiError && e.isUnauthorized) unauthorized.current?.();
        setConfig(null);
        setReady(true);
      });
    return () => ctl.abort();
  }, [api]);

  const enabled = config !== null;
  const transitional = anyTransitional(hosts) || Object.keys(removing).length > 0;
  useEffect(() => {
    if (!enabled) return;
    const ctl = new AbortController();
    getHosts(api, ctl.signal)
      .then((r) => {
        if (ctl.signal.aborted) return;
        setHosts((prev) => keepFailedProviders(prev, r.hosts ?? [], r.errors));
        // A removed host that is no longer listed is gone: forget it.
        const listed = new Set((r.hosts ?? []).map((h) => h.id));
        setRemoving((prev) => {
          const kept = Object.entries(prev).filter(([id]) => listed.has(id));
          return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
        });
        setHostErrors(r.errors ?? {});
        setHostsLoaded(true);
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        if (e instanceof ApiError && e.isUnauthorized) unauthorized.current?.();
        setHostsLoaded(true);
      });
    return () => ctl.abort();
  }, [api, enabled, tick]);

  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(
      () => document.visibilityState !== 'hidden' && setTick((n) => n + 1),
      transitional ? TRANSITION_POLL_MS : SETTLED_POLL_MS,
    );
    return () => clearInterval(t);
  }, [enabled, transitional]);

  const hasHosts = hosts.length > 0;
  useEffect(() => {
    if (!hasHosts) return;
    const t = setInterval(() => setNow(Date.now()), NOW_MS);
    return () => clearInterval(t);
  }, [hasHosts]);

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  // One object per state, so a page collecting several operators' clouds does not re-render on every render.
  return useMemo(
    () => ({
      api,
      config,
      ready,
      hosts,
      hostsLoaded,
      hostErrors,
      now,
      refresh,
      notice,
      setNotice,
      removing,
      markRemoving,
    }),
    [api, config, ready, hosts, hostsLoaded, hostErrors, now, refresh, notice, removing, markRemoving],
  );
}
