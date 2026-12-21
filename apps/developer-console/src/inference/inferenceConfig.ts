/**
 * Inference-slice runtime configuration.
 *
 * Same pattern as storage/billing: a deployed build reads these from
 * `/config.js` (`window.__RUNTIME_CONFIG__.inference`, mounted by the Helm
 * chart), local `npm run dev` falls back to `VITE_*`, then to the Dragon
 * **devnet** defaults below.
 *
 *   - gatewayUrl     The inference gateway's own address, for the console's
 *                    own reads only, which the API host does not route:
 *                    GET /api/v1/models (the catalogue with replica state),
 *                    GET /api/v1/limits and GET /api/v1/metrics (a bucket's
 *                    limits and usage, a COMPUTE-scoped DDC access token as
 *                    Bearer). Never shown.
 *   - apiUrl         The inference API as developers call it, and as every
 *                    snippet, command and agent definition the console shows
 *                    names it: `https://api.<domain>/inference`
 *                    (src/cluster/clusterDomain.ts). The API host routes only
 *                    the `/inference` prefix to the gateway.
 *   - modelsCdnUrl   CDN serving published model manifests at
 *                    `{cdn}/{bucket}/models/{name}/{version}/model.json`
 *                    (pricing, context window, task, sovereign/remote).
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { inferenceApiUrl } from '~/cluster/clusterDomain';

const env = import.meta.env;

type InferenceRuntime = { gatewayUrl?: string; modelsCdnUrl?: string };

const trim = (v: string) => v.replace(/\/+$/, '');
const runtime =
  (typeof window !== 'undefined' &&
    (window as { __RUNTIME_CONFIG__?: { inference?: InferenceRuntime } }).__RUNTIME_CONFIG__) ||
  {};
const pick = (key: keyof InferenceRuntime, fromEnv: string | undefined, fallback: string) =>
  (runtime.inference?.[key] as string | undefined) || fromEnv || fallback;

const gatewayUrl = trim(
  pick('gatewayUrl', env.VITE_INFERENCE_GATEWAY_URL, 'https://inference-gateway.compute.dev.ddcdragon.com'),
);

export const inferenceConfig = {
  gatewayUrl,
  apiUrl: inferenceApiUrl(clusterConfig.domain, gatewayUrl),
  modelsCdnUrl: trim(pick('modelsCdnUrl', env.VITE_MODELS_CDN_URL, 'https://cdn.dragon-1.xyz')),
};

export type InferenceConfig = typeof inferenceConfig;
