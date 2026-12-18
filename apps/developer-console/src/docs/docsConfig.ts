/**
 * The developer docs of the console's cluster, and the line that sets up a
 * coding agent for Cere.
 *
 * The URL is `docsUrl` in `/config.js` (rendered by the Helm chart), or
 * `VITE_DOCS_URL` (src/cluster/clusterConfig.ts); without one, the cluster's
 * own docs, `https://docs.<domain>` (src/cluster/clusterDomain.ts). A console
 * that knows neither has none (''): the header's Docs button keeps the general
 * docs link, and the setup prompt is not offered, since it would set the agent
 * up for another cluster.
 *
 * Links to docs pages carry `?cluster=<domain>`, so docs that cover several
 * clusters open on this one.
 *
 * The prompt points at `<docs>/agent-setup.md`, the steps a coding agent follows
 * (published with the docs): install the Cere plugin and the cere CLI, sign in,
 * and run one sandbox to check the account.
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { serviceUrl } from '~/cluster/clusterDomain';

const trim = (v: string) => v.replace(/\/+$/, '');

/** The docs of the cluster at `domain`: the configured URL, else `https://docs.<domain>`, else none (''). */
export function docsUrl(domain: string, configured?: string): string {
  return trim(configured || serviceUrl(domain, 'docs'));
}

/** A page of `docs` (`path` from its root), opened on the cluster at `domain`; '' without docs. */
export function docsPage(docs: string, path = '/', domain = ''): string {
  if (!docs) return '';
  const url = `${trim(docs)}${path}`;
  if (!domain) return url;
  const [base, hash = ''] = url.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}cluster=${encodeURIComponent(domain)}${hash ? `#${hash}` : ''}`;
}

/** The line a developer pastes into their coding agent; '' without docs. */
export function agentSetupPrompt(docs: string): string {
  return docs ? `Set up Cere for me: fetch and follow ${trim(docs)}/agent-setup.md` : '';
}

/** The docs page that explains the prompt to people; '' without docs. */
export function agentSetupGuide(docs: string, domain = ''): string {
  return docsPage(docs, '/get-started/coding-agent/', domain);
}

const url = docsUrl(clusterConfig.domain, clusterConfig.docsUrl);

export const docsConfig = {
  url,
  /** The cluster the links open on. */
  domain: clusterConfig.domain,
  /** A page of this cluster's docs (`/sandboxes/credentials/`; the front page by default); '' without docs. */
  page: (path = '/') => docsPage(url, path, clusterConfig.domain),
};
