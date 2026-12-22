/**
 * The cluster this console serves, and its public-page settings.
 *
 * - `domain`: the cluster's domain, from which every service's address follows (src/cluster/clusterDomain.ts):
 *   `clusterDomain` in `/config.js` (or `VITE_CLUSTER_DOMAIN`) when set, else this console's own host minus
 *   `developer.`, else the domain of a configured service URL. '' when nothing names one.
 * - `clusterName`: the cluster's name (`clusterName`, else `VITE_DDC_CLUSTER_NAME`), with no fallback at all: a
 *   deployment that names no cluster shows none.
 * - `consoleBackendUrl` (the public `/api/v1/public/cluster` summary) and `docsUrl`, as configured in `/config.js`
 *   (`window.__RUNTIME_CONFIG__`, mounted by the Helm chart) or `VITE_*` env. Only a local `npm run dev` falls back
 *   to devnet's console backend; the docs fall back to the network's one docs site, whose links name this cluster
 *   (src/docs/docsConfig.ts).
 */
import { clusterDomainFrom } from './clusterDomain';

const env = import.meta.env;

type Runtime = {
  consoleBackendUrl?: string;
  docsUrl?: string;
  clusterName?: string;
  clusterDomain?: string;
  storage?: { ddcS3GatewayUrl?: string };
  inference?: { gatewayUrl?: string };
  compute?: { gatewayUrl?: string };
};

const DEV_FALLBACK: Partial<Record<'consoleBackendUrl' | 'docsUrl', string>> = {
  consoleBackendUrl: 'https://console-backend.compute.dev.ddcdragon.com',
};

const trim = (v: string) => v.trim().replace(/\/+$/, '');
const runtime: Runtime =
  (typeof window !== 'undefined' && (window as { __RUNTIME_CONFIG__?: Runtime }).__RUNTIME_CONFIG__) || {};

const pick = (key: 'consoleBackendUrl' | 'docsUrl', fromEnv: string | undefined): string | undefined => {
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
  /** The docs site, as configured. Pages read it through src/docs/docsConfig.ts, which falls back to the network's. */
  docsUrl: pick('docsUrl', env.VITE_DOCS_URL),
  /** The header's "Connected to …" chip and the sign-in page; '' shows no chip. */
  clusterName: clusterNameFrom(runtime.clusterName, env.VITE_DDC_CLUSTER_NAME),
  /** The cluster's domain (`test.dragon-2.xyz`); '' when nothing names one. */
  domain: clusterDomainFrom({
    configured: runtime.clusterDomain || env.VITE_CLUSTER_DOMAIN,
    host: typeof window !== 'undefined' ? window.location?.hostname : undefined,
    serviceUrls: [
      runtime.inference?.gatewayUrl,
      runtime.storage?.ddcS3GatewayUrl,
      runtime.compute?.gatewayUrl,
      env.VITE_INFERENCE_GATEWAY_URL,
      env.VITE_DDC_S3_GATEWAY_URL,
      env.VITE_COMPUTE_GATEWAY_URL,
    ],
  }),
};
