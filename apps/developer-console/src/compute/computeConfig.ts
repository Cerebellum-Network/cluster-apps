/**
 * Compute-slice runtime configuration (sandboxes and agents).
 *
 * Same pattern as storage/inference/billing: a deployed build reads these from
 * `/config.js` (`window.__RUNTIME_CONFIG__.compute`, mounted by the Helm chart
 * cef-developer-console), local `npm run dev` falls back to `VITE_*`, then to
 * the API of the console's cluster, `api.<domain>` (src/cluster/clusterDomain.ts),
 * if the console knows its domain.
 *
 *   - gatewayUrl   The compute gateway (ddc-node cluster/agent-gateway): the
 *                  public sandbox API under `/v1` (sandboxes, exec, files, logs,
 *                  secrets, egress log, usage records). Every route takes a
 *                  COMPUTE-scoped DDC access token as `Authorization: Bearer`.
 *
 * The default follows the cluster on purpose: the token is minted for a bucket
 * of the console's cluster, and another cluster's gateway does not know that
 * bucket. It is `api.<domain>`, the host the CLI and the SDK call too: every
 * route the console uses (`/v1/sandboxes…`, `/v1/secrets…`) answers there. A
 * console that knows no domain gets no gateway, and the Sandboxes and Agents
 * pages say so (`isComputeConfigured`), rather than reading buckets on one
 * cluster and calling a gateway on another.
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { serviceUrl } from '~/cluster/clusterDomain';
import { config } from '~/config';

const env = import.meta.env;

type ComputeRuntime = { gatewayUrl?: string };

const trim = (v: string) => v.replace(/\/+$/, '');
const runtime =
  (typeof window !== 'undefined' &&
    (window as { __RUNTIME_CONFIG__?: { compute?: ComputeRuntime } }).__RUNTIME_CONFIG__) ||
  {};

/** The gateway of the cluster at `domain`: the configured one, else `api.<domain>`, else none (''). */
export function computeGatewayUrl(domain: string, configured?: string): string {
  return trim(configured || serviceUrl(domain, 'api'));
}

export const computeConfig = {
  gatewayUrl: computeGatewayUrl(clusterConfig.domain, runtime.compute?.gatewayUrl || env.VITE_COMPUTE_GATEWAY_URL),
  /** The network whose buckets the console bills (config.network). */
  network: config.network,
};

/** Whether this console has a compute gateway (sandboxes and agents) at all. */
export const isComputeConfigured = (): boolean => !!computeConfig.gatewayUrl;

export type ComputeConfig = typeof computeConfig;
