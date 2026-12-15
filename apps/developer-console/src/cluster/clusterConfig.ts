/**
 * Public-page runtime configuration: the cluster's console backend (its public
 * `/api/v1/public/cluster` summary) and the docs site. A deployed build reads
 * them from `/config.js` (`window.__RUNTIME_CONFIG__.consoleBackendUrl`,
 * `.docsUrl`, mounted by the Helm chart) or `VITE_*` env; only a local
 * `npm run dev` falls back to devnet. A build without one leaves it unset: the
 * page then hides the cluster stats and links the default docs, never devnet's.
 */
const env = import.meta.env;

type Runtime = { consoleBackendUrl?: string; docsUrl?: string };

const DEV_FALLBACK = {
  consoleBackendUrl: 'https://console-backend.compute.dev.ddcdragon.com',
  docsUrl: 'https://docs.compute.dev.ddcdragon.com',
};

const trim = (v: string) => v.trim().replace(/\/+$/, '');
const runtime: Runtime =
  (typeof window !== 'undefined' && (window as { __RUNTIME_CONFIG__?: Runtime }).__RUNTIME_CONFIG__) || {};

const pick = (key: keyof Runtime, fromEnv: string | undefined): string | undefined => {
  const v = runtime[key] || fromEnv;
  if (v) return trim(v);
  return env.DEV ? DEV_FALLBACK[key] : undefined;
};

export const clusterConfig = {
  /** This cluster's console backend: GET /api/v1/public/cluster. */
  consoleBackendUrl: pick('consoleBackendUrl', env.VITE_CONSOLE_BACKEND_URL),
  /** The docs site, as configured. Pages read it through src/docs/docsConfig.ts, which falls back to the network's own. */
  docsUrl: pick('docsUrl', env.VITE_DOCS_URL),
};
