/**
 * Public-page runtime configuration: the cluster's console backend (its public
 * `/api/v1/public/cluster` summary) and the docs site. A deployed build reads
 * them from `/config.js` (`window.__RUNTIME_CONFIG__.consoleBackendUrl`,
 * `.docsUrl`, mounted by the Helm chart) or `VITE_*` env; only a local
 * `npm run dev` falls back to devnet. A build without one leaves it unset: the
 * page then hides the cluster stats and links the default docs, never devnet's.
 *
 * The cluster's name (`clusterName`, else `VITE_DDC_CLUSTER_NAME`) has no
 * fallback at all: a deployment that names no cluster shows none.
 */
const env = import.meta.env;

type Runtime = { consoleBackendUrl?: string; docsUrl?: string; clusterName?: string };

const DEV_FALLBACK = {
  consoleBackendUrl: 'https://console-backend.compute.dev.ddcdragon.com',
  docsUrl: 'https://docs.compute.dev.ddcdragon.com',
};

const trim = (v: string) => v.trim().replace(/\/+$/, '');
const runtime: Runtime =
  (typeof window !== 'undefined' && (window as { __RUNTIME_CONFIG__?: Runtime }).__RUNTIME_CONFIG__) || {};

const pick = (key: keyof typeof DEV_FALLBACK, fromEnv: string | undefined): string | undefined => {
  const v = runtime[key] || fromEnv;
  if (v) return trim(v);
  return env.DEV ? DEV_FALLBACK[key] : undefined;
};

/**
 * The cluster's name as the deployment sets it ("Dragon 2 (TESTNET)"), else the
 * build's; '' when neither names one.
 */
export function clusterNameFrom(configured: unknown, fromEnv: string | undefined): string {
  const name = typeof configured === 'string' && configured.trim() ? configured : (fromEnv ?? '');
  return name.trim();
}

export const clusterConfig = {
  /** This cluster's console backend: GET /api/v1/public/cluster. */
  consoleBackendUrl: pick('consoleBackendUrl', env.VITE_CONSOLE_BACKEND_URL),
  /** The docs site, as configured. Pages read it through src/docs/docsConfig.ts, which falls back to the network's own. */
  docsUrl: pick('docsUrl', env.VITE_DOCS_URL),
  /** The header's "Connected to …" chip and the sign-in page; '' shows no chip. */
  clusterName: clusterNameFrom(runtime.clusterName, env.VITE_DDC_CLUSTER_NAME),
};
