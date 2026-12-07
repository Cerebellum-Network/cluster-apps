import { useEffect, useState } from 'react';

import { clusterConfig } from './clusterConfig';

/** GET {consoleBackendUrl}/api/v1/public/cluster: no auth; `missing` names what the backend could not read. */
export interface ClusterSummary {
  models_available?: number;
  storage_free_bytes?: number;
  nodes?: number;
  cache_nodes?: number;
  missing?: string[];
}

/** The cluster summary, or null while loading, unconfigured or after a failed request. */
export function useClusterSummary(): ClusterSummary | null {
  const [summary, setSummary] = useState<ClusterSummary | null>(null);
  useEffect(() => {
    const base = clusterConfig.consoleBackendUrl;
    if (!base) return;
    let cancelled = false;
    fetch(`${base}/api/v1/public/cluster`)
      .then((r) => (r.ok ? (r.json() as Promise<ClusterSummary>) : null))
      .then((s) => !cancelled && setSummary(s))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return summary;
}
