/**
 * The developer docs of the console's network, and the line that sets up a
 * coding agent for Cere.
 *
 * Same pattern as compute (src/compute/computeConfig.ts): a deployed build reads
 * `docs.url` from `/config.js`, local `npm run dev` falls back to
 * `VITE_DOCS_URL`, then to the docs of the console's network (`config.network`).
 * A network without its own docs has none (''): the header's Docs button keeps
 * the general docs link, and the setup prompt is not offered, since it would set
 * the agent up for another network.
 *
 * The prompt points at `<docs>/agent-setup.md`, the steps a coding agent follows
 * (published with the docs): install the Cere plugin and the cere CLI, sign in,
 * store the inference credential, and check that a sandbox can call a model.
 */
import { config } from '~/config';

const env = import.meta.env;

type DocsRuntime = { url?: string };

/** The developer docs of each network that has them. */
export const DOCS_BY_NETWORK: Readonly<Record<string, string>> = {
  devnet: 'https://docs.compute.dev.ddcdragon.com',
};

const trim = (v: string) => v.replace(/\/+$/, '');
const runtime =
  (typeof window !== 'undefined' && (window as { __RUNTIME_CONFIG__?: { docs?: DocsRuntime } }).__RUNTIME_CONFIG__) ||
  {};

/** The docs for `network`: the configured URL, else that network's own, else none (''). */
export function docsUrl(network: string, configured?: string): string {
  return trim(configured || DOCS_BY_NETWORK[network] || '');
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
  url: docsUrl(config.network, runtime.docs?.url || env.VITE_DOCS_URL),
};
