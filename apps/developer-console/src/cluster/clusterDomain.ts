/**
 * The cluster's domain, and the addresses that follow from it.
 *
 * Every cluster has one domain, and each of its services is a fixed subdomain of it (ddc-node
 * `docs/compute/proposals/cli-multi-cluster.md`): `api.`, `developer.` (this console), `inference-gateway.`,
 * `ddc-s3-gateway.` and `docs.`. A configured URL on the API's old name, `agent-gateway.`, still tells the domain;
 * the console never shows that name.
 *
 *   devnet             compute.dev.ddcdragon.com
 *   Dragon 1 testnet   compute.test.ddcdragon.com
 *   Dragon 2 testnet   test.dragon-2.xyz
 *
 * Pure: src/cluster/clusterConfig.ts reads the deployment's values and calls these.
 */

/** The service labels of the contract. A cluster domain never starts with one. */
export const SERVICE_LABELS = [
  'api',
  'developer',
  'inference-gateway',
  'ddc-s3-gateway',
  'docs',
  'agent-gateway',
] as const;
export type ServiceLabel = (typeof SERVICE_LABELS)[number];

const isService = (label: string): label is ServiceLabel => (SERVICE_LABELS as readonly string[]).includes(label);

/** A DNS name of two labels or more, each of letters, digits and inner hyphens. */
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** The host of `value`: a bare name or a URL, lowercased, without scheme, port, path or trailing dot. */
function hostOf(value: string): string {
  const v = value.trim().toLowerCase();
  if (!v) return '';
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(v) ? v : `https://${v}`).hostname.replace(/\.$/, '');
  } catch {
    return '';
  }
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
  const domain = isService(first) ? rest.join('.') : host;
  return HOSTNAME.test(domain) ? domain : '';
}

/** The cluster domain of a service's host or URL (`inference-gateway.test.dragon-2.xyz`); '' for any other host. */
export function domainOfService(value: string | undefined): string {
  if (!value) return '';
  const host = hostOf(value);
  const [first, ...rest] = host.split('.');
  const domain = rest.join('.');
  return isService(first) && HOSTNAME.test(domain) ? domain : '';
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
export const serviceUrl = (domain: string, service: ServiceLabel): string =>
  domain ? `https://${service}.${domain}` : '';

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
