/**
 * The developer docs, and the line that sets up a coding agent for Cere.
 *
 * The docs are one site for the whole network, not one per cluster:
 * `NETWORK_DOCS_URL`, unless the deployment sets `docsUrl` in `/config.js`
 * (rendered by the Helm chart) or a build sets `VITE_DOCS_URL`
 * (src/cluster/clusterConfig.ts).
 *
 * Every link to them carries `?cluster=<domain>`, the console's cluster
 * (src/cluster/clusterDomain.ts), so the docs open on that cluster: its
 * addresses and its `cere login`. A console that knows no domain links to the
 * docs as they are.
 *
 * The prompt points at the steps a coding agent follows (published with the
 * docs): install the Cere plugin and the cere CLI, sign in, and run one sandbox
 * to check the account. The docs publish one such file per cluster,
 * `<docs>/md/<domain>/agent-setup.md`, so the agent is set up for the console's
 * cluster; a console that knows no domain points at `<docs>/agent-setup.md`.
 */
import { clusterConfig } from '~/cluster/clusterConfig';

/** The network's developer docs: one site for every cluster. */
export const NETWORK_DOCS_URL = 'https://docs.compute.dev.ddcdragon.com';

const trim = (v: string) => v.replace(/\/+$/, '');

/** The docs: the configured URL, else the network's. */
export function docsUrl(configured?: string): string {
  return trim(configured || NETWORK_DOCS_URL);
}

/** A page of `docs` (`path` from its root), opened on the cluster at `domain`; '' without docs. */
export function docsPage(docs: string, path = '/', domain = ''): string {
  if (!docs) return '';
  const url = `${trim(docs)}${path}`;
  if (!domain) return url;
  const [base, hash = ''] = url.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}cluster=${encodeURIComponent(domain)}${hash ? `#${hash}` : ''}`;
}

/** The setup steps for the cluster at `domain`: `<docs>/md/<domain>/agent-setup.md`; '' without docs. */
export function agentSetupFile(docs: string, domain = ''): string {
  if (!docs) return '';
  return `${trim(docs)}${domain ? `/md/${encodeURIComponent(domain)}` : ''}/agent-setup.md`;
}

/** The line a developer pastes into their coding agent, for the cluster at `domain`; '' without docs. */
export function agentSetupPrompt(docs: string, domain = ''): string {
  return docs ? `Set up Cere for me: fetch and follow ${agentSetupFile(docs, domain)}` : '';
}

/** The docs page that explains the prompt to people; '' without docs. */
export function agentSetupGuide(docs: string, domain = ''): string {
  return docsPage(docs, '/get-started/coding-agent/', domain);
}

const url = docsUrl(clusterConfig.docsUrl);

export const docsConfig = {
  url,
  /** The cluster the links open on. */
  domain: clusterConfig.domain,
  /** A page of the docs (`/sandboxes/credentials/`; the front page by default), opened on this cluster. */
  page: (path = '/') => docsPage(url, path, clusterConfig.domain),
};
