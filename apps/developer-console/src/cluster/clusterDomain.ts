/**
 * The cluster's domain, and the addresses that follow from it.
 *
 * Every cluster has one domain, and each service developers call is a fixed subdomain of it, as the developer docs
 * give them:
 *
 *   api.<domain>         the API: sandboxes and agents under `/v1`, and the inference API under `/inference`, where
 *                        the inference gateway's own paths are: the OpenAI-compatible base URL `…/inference/openai/v1`,
 *                        the Anthropic-compatible `…/inference/anthropic` and the native API `…/inference/api/v1`
 *   s3.<domain>          the S3 API of the cluster's storage, path-style
 *   developer.<domain>   this console
 *
 *   devnet             compute.dev.ddcdragon.com
 *   Dragon 1 testnet   compute.test.ddcdragon.com
 *   Dragon 2 testnet   test.dragon-2.xyz
 *
 * The developer docs are one site for the whole network, not a service of each cluster (src/docs/docsConfig.ts), so
 * `docs.` is not a service label: `domainOfService` reads no cluster domain from a `docs.` host, while
 * `normalizeDomain`, given one as a `clusterDomain`, keeps it whole like any other name (`docs.test.dragon-2.xyz`).
 *
 * A deployment's `config.js` may still name a service by an older host (`agent-gateway.`, `inference-gateway.`,
 * `ddc-s3-gateway.`). Such a URL still tells the domain, and the console may call it for its own requests, but
 * nothing the console shows names one: `serviceUrl` builds only the hosts above.
 *
 * Pure: src/cluster/clusterConfig.ts reads the deployment's values and calls these.
 */

/** The services a developer is shown, each at `https://<service>.<domain>`. */
export const SERVICES = ['api', 's3', 'developer'] as const;
export type Service = (typeof SERVICES)[number];

/** Older hosts a configured URL may still name: they tell the domain, and are never shown. */
const OLD_SERVICE_HOSTS = ['agent-gateway', 'inference-gateway', 'ddc-s3-gateway'] as const;

/** Every first label that names a service rather than a domain. A cluster domain never starts with one. */
const isServiceLabel = (label: string): boolean =>
  (SERVICES as readonly string[]).includes(label) || (OLD_SERVICE_HOSTS as readonly string[]).includes(label);

/**
 * A DNS name of two labels or more, each of letters, digits and inner hyphens, the last not all digits: an IP address
 * (`127.0.0.1`) is no cluster domain.
 */
const HOSTNAME =
  /^(?=.{1,253}$)(?!.*\.[0-9]+$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const trim = (v: string) => v.trim().replace(/\/+$/, '');

/** `value` as a URL: a bare host gets `https://`. null when it does not parse. */
function urlOf(value: string): URL | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(v) ? v : `https://${v}`);
  } catch {
    return null;
  }
}

/**
 * The host of `value`: a bare name or a URL, lowercased, without scheme, port, path or trailing dot; '' when it does not
 * parse. What a snippet names a host by (`--host`, an `--allow` rule): never with a port.
 */
export function hostOf(value: string): string {
  return urlOf(value)?.hostname.replace(/\.$/, '') ?? '';
}

/**
 * The cluster domain `value` names, as `cere login --url` reads it: `test.dragon-2.xyz`, `https://test.dragon-2.xyz`
 * or the URL of one of its services (`https://developer.test.dragon-2.xyz/billing`), whose service label is dropped.
 * '' for anything that is not a domain.
 */
export function normalizeDomain(value: unknown): string {
  if (typeof value !== 'string') return '';
  const host = hostOf(value);
  const [first, ...rest] = host.split('.');
  const domain = isServiceLabel(first) ? rest.join('.') : host;
  return HOSTNAME.test(domain) ? domain : '';
}

/**
 * The cluster domain of a service's host or URL (`api.test.dragon-2.xyz`, or an older host a `config.js` may still
 * set, `inference-gateway.test.dragon-2.xyz`); '' for any other host.
 */
export function domainOfService(value: string | undefined): string {
  if (!value) return '';
  const host = hostOf(value);
  const [first, ...rest] = host.split('.');
  const domain = rest.join('.');
  return isServiceLabel(first) && HOSTNAME.test(domain) ? domain : '';
}

/**
 * The cluster's domain: the deployment's `clusterDomain` when it sets one, else this console's own host minus
 * `developer.`, else the domain of the first configured service URL that follows the contract; '' when none does
 * (a console on localhost with nothing configured).
 */
export function clusterDomainFrom({
  configured,
  host,
  serviceUrls = [],
}: {
  configured?: unknown;
  host?: string;
  serviceUrls?: (string | undefined)[];
}): string {
  const set = normalizeDomain(configured);
  if (set) return set;
  const own = host && hostOf(host).startsWith('developer.') ? domainOfService(host) : '';
  if (own) return own;
  for (const url of serviceUrls) {
    const d = domainOfService(url);
    if (d) return d;
  }
  return '';
}

/** `https://<service>.<domain>`; '' without a domain. */
export const serviceUrl = (domain: string, service: Service): string => (domain ? `https://${service}.${domain}` : '');

/**
 * The address developers are shown for `service`: `https://<service>.<domain>` on the cluster's domain, else on the
 * domain the configured URL's own host names (an older host such as `ddc-s3-gateway.<domain>`). Only a configured
 * URL that names no cluster domain at all (a gateway on localhost) is shown as it is; '' when there is nothing.
 */
export function shownServiceUrl(domain: string, service: Service, configured = ''): string {
  return serviceUrl(domain || domainOfService(configured), service) || trim(configured);
}

/** The path under `api.<domain>` at which the API serves the inference API: the gateway's own paths, under it. */
export const INFERENCE_PATH = '/inference';

/**
 * The inference gateway's own APIs, each a path under the inference API (the API host strips `/inference` and
 * forwards the rest to the gateway): the OpenAI-compatible base URL, the Anthropic-compatible one (the Anthropic SDK
 * appends `/v1/messages`) and the gateway's native API (`/inference`, `/models`, `/limits`, `/metrics`).
 */
export const INFERENCE_APIS = { openai: '/openai/v1', anthropic: '/anthropic', native: '/api/v1' } as const;
export type InferenceApi = keyof typeof INFERENCE_APIS;

/**
 * The inference API developers call: `https://api.<domain>/inference`, under which each of the gateway's APIs is
 * (`inferenceUrl`). Without a domain, the configured gateway as it is, which serves the same paths at its root. ''
 * when there is neither.
 */
export function inferenceApiUrl(domain: string, configuredGateway = ''): string {
  const d = domain || domainOfService(configuredGateway);
  return d ? `${serviceUrl(d, 'api')}${INFERENCE_PATH}` : trim(configuredGateway);
}

/**
 * `path` under one of the gateway's APIs on the inference API `inferenceApi` (`inferenceApiUrl`):
 * `https://api.<domain>/inference/openai/v1`, `…/inference/anthropic`, `…/inference/api/v1/models`. '' without an
 * inference API.
 */
export function inferenceUrl(inferenceApi: string, api: InferenceApi, path = ''): string {
  const base = trim(inferenceApi);
  return base ? `${base}${INFERENCE_APIS[api]}${path}` : '';
}

/**
 * The cluster domain whose inference API `baseUrl` is on: `https://api.<domain>/inference` or any path under it
 * (`…/inference/anthropic`), or the older `https://inference-gateway.<domain>/…` an agent definition may still name.
 * '' for any other URL.
 */
export function inferenceDomainOf(baseUrl: string): string {
  const u = urlOf(baseUrl);
  if (!u) return '';
  const host = u.hostname.replace(/\.$/, '');
  const [first, ...rest] = host.split('.');
  const domain = rest.join('.');
  if (!HOSTNAME.test(domain)) return '';
  if (first === 'inference-gateway') return domain;
  const path = u.pathname.replace(/\/+$/, '');
  return first === 'api' && (path === INFERENCE_PATH || path.startsWith(`${INFERENCE_PATH}/`)) ? domain : '';
}

/**
 * The cere CLI profile for a cluster: its name as a slug (`Dragon 2 (TESTNET)` → `dragon-2-testnet`). '' without a
 * name, and the CLI then names the profile after the domain.
 */
export function profileSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
