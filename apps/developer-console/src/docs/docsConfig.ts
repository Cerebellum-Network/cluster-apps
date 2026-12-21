/**
 * The developer docs of the console's network, and the line that sets up a
 * coding agent for Cere.
 *
 * The URL is the public page's (src/cluster/clusterConfig.ts): `docsUrl` in
 * `/config.js` (rendered by the Helm chart), or `VITE_DOCS_URL`; without one,
 * the docs of the console's network (`config.network`). A network without its
 * own docs has none (''): the header's Docs button keeps the general docs link,
 * and the setup prompt is not offered, since it would set the agent up for
 * another network.
 *
 * The prompt points at `<docs>/agent-setup.md`, the steps a coding agent follows
 * (published with the docs): install the Cere plugin and the cere CLI, sign in,
 * and run one sandbox to check the account.
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { config } from '~/config';

/** The developer docs of each network that has them. */
export const DOCS_BY_NETWORK: Readonly<Record<string, string>> = {
  devnet: 'https://docs.compute.dev.ddcdragon.com',
};

const trim = (v: string) => v.replace(/\/+$/, '');

/** The docs for `network`: the configured URL, else that network's own, else none (''). */
export function docsUrl(network: string, configured?: string): string {
  const own = Object.prototype.hasOwnProperty.call(DOCS_BY_NETWORK, network) ? DOCS_BY_NETWORK[network] : '';
  return trim(configured || own);
}

/** The line a developer pastes into their coding agent; '' without docs. */
export function agentSetupPrompt(docs: string): string {
  return docs ? `Set up Cere for me: fetch and follow ${docs}/agent-setup.md` : '';
}

/** The docs page that explains the prompt to people; '' without docs. */
export function agentSetupGuide(docs: string): string {
  return docs ? `${docs}/get-started/coding-agent/` : '';
}

export const docsConfig = {
  url: docsUrl(config.network, clusterConfig.docsUrl),
};
