/**
 * The `cere login` line for this console's cluster.
 *
 * cere 0.2.0 signs in to a cluster by its domain and keeps each cluster's login
 * in a profile (ddc-node `docs/compute/proposals/cli-multi-cluster.md`):
 *
 *   cere login --url test.dragon-2.xyz --profile dragon-2-testnet --default
 *
 * The profile is the cluster's name as a slug, and `--default` makes the
 * commands that follow (the quickstarts' `cere sandbox create`, `cere secret
 * set`) run on this cluster, whichever one the CLI signed in to before.
 *
 * cere 0.1.x has no `--url`: it signs in to the API you name,
 * `--api-url https://agent-gateway.<domain>` (`cliLoginLegacy`).
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { profileSlug, serviceUrl } from '~/cluster/clusterDomain';

export interface CliCluster {
  /** The cluster's domain; '' when the console knows none. */
  domain: string;
  /** The cluster's name ("Dragon 2 (TESTNET)"); '' when it has none. */
  name: string;
}

/** This console's cluster. */
const thisCluster = (): CliCluster => ({ domain: clusterConfig.domain, name: clusterConfig.clusterName });

/**
 * `cere login` on `cluster`, with `flags` (`--no-browser`, `--token-stdin`). Plain `cere login` when the console
 * knows no domain. Without a name there is no `--profile`, and the CLI names the profile after the domain.
 */
export function cliLogin(flags = '', cluster: CliCluster = thisCluster()): string {
  const { domain } = cluster;
  const profile = profileSlug(cluster.name);
  return [
    'cere login',
    domain && `--url ${domain}`,
    domain && profile && `--profile ${profile}`,
    domain && '--default',
    flags,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The same sign-in for cere 0.1.x, which knows only the API's old name; '' when the console knows no domain. */
export function cliLoginLegacy(flags = '', cluster: CliCluster = thisCluster()): string {
  if (!cluster.domain) return '';
  return ['cere login', `--api-url ${serviceUrl(cluster.domain, 'agent-gateway')}`, flags].filter(Boolean).join(' ');
}

/** The CLI version that reads `--url` and `--profile`. */
export const CLI_PROFILES_VERSION = '0.2.0';
