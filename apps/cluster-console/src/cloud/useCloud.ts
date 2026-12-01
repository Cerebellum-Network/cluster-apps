import { useCallback, useEffect, useState } from 'react';

import { getCloud, getHosts, type CloudConfig, type CloudHost } from '~/api/cloud';
import { useSession } from '~/session/SessionProvider';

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
  /** The config when the cluster has cloud hosts; null hides the feature (disabled, not a manager, or an older backend). */
  config: (CloudConfig & { enabled: true }) | null;
  hosts: CloudHost[];
  /** Providers whose hosts could not be listed, with why; their last known hosts stay in `hosts`. */
  hostErrors: Record<string, string>;
  /** A clock for the time to auto-stop, ticking while there are hosts. */
  now: number;
  refresh: () => void;
  notice: HostNotice | null;
  setNotice: (n: HostNotice | null) => void;
  /** The Add host dialog, opened from the toast too. */
  addOpen: boolean;
  setAddOpen: (open: boolean) => void;
}

/**
 * The cloud config once, then the hosts: every 10 s while any host is
 * changing (provisioning, booting, stopping, or running without its node), every
 * minute otherwise. A config that cannot be read hides the feature, as
 * `enabled: false` does; a failed hosts read keeps the last hosts.
 */
export function useCloud(): Cloud {
  const { api } = useSession();
  const [config, setConfig] = useState<Cloud['config']>(null);
  const [hosts, setHosts] = useState<CloudHost[]>([]);
  const [hostErrors, setHostErrors] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<HostNotice | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const ctl = new AbortController();
    getCloud(api, ctl.signal)
      .then((c) => !ctl.signal.aborted && setConfig(cloudEnabled(c) ? c : null))
      .catch(() => !ctl.signal.aborted && setConfig(null));
    return () => ctl.abort();
  }, [api]);

  const enabled = config !== null;
  const transitional = anyTransitional(hosts);
  useEffect(() => {
    if (!enabled) return;
    const ctl = new AbortController();
    getHosts(api, ctl.signal)
      .then((r) => {
        if (ctl.signal.aborted) return;
        setHosts((prev) => keepFailedProviders(prev, r.hosts ?? [], r.errors));
        setHostErrors(r.errors ?? {});
      })
      .catch(() => undefined);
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
  return { config, hosts, hostErrors, now, refresh, notice, setNotice, addOpen, setAddOpen };
}
