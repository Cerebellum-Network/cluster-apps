/**
 * The example agents: the `*.json` assets of the CLI's release (ddc-node
 * `cli/v0.1.15`, from `examples/agents/` at the tagged commit), byte for byte in
 * these files. Update them with the release: download the assets over these
 * files. Each input is a question the example's tools and allowed hosts can answer.
 *
 * The release's definitions call devnet's models (`model.base_url`). The console
 * runs and shows them on its own cluster: the same definition with the model on
 * this cluster's inference gateway (`onModelGateway`), whose key is the token
 * the CLI signed in with. The release's `langgraph.json` is left out: LangGraph
 * is a framework, not an agent to show.
 */
import { validateAgentDefinition, type AgentDefinition } from '~/compute/agentDefinition';
import { inferenceConfig } from '~/inference/inferenceConfig';
import research from './research.json';
import sre from './sre.json';

/** The release the examples come from. */
export const EXAMPLES_RELEASE = 'cli/v0.1.15';

export interface AgentExample {
  def: AgentDefinition;
  /** The release asset's file name. */
  file: string;
  /** What the example is asked in the quickstart. */
  input: string;
  /** What it shows, in a line. */
  shows: string;
}

const checked = (doc: unknown, file: string): AgentDefinition => {
  const errors = validateAgentDefinition(doc);
  if (errors.length) throw new Error(`${file} is not a cere.agent/v1 definition: ${errors.join(' ')}`);
  return doc as AgentDefinition;
};

/** The examples as the release has them, models on devnet. */
export const RELEASE_EXAMPLES: AgentExample[] = [
  {
    def: checked(research, 'research.json'),
    file: 'research.json',
    input: 'Write a short brief on how gVisor isolates containers, citing https://gvisor.dev/docs/',
    shows: 'Claude Code in the agent runner, reading one allowed site and citing it.',
  },
  {
    def: checked(sre, 'sre.json'),
    file: 'sre.json',
    input:
      'Read-only status of github.com/Cerebellum-Network/cluster-apps: last 3 commits on dev, latest CI runs, open PRs about sandboxes',
    shows: 'A GitHub credential the proxy adds to api.github.com calls; the agent never holds it.',
  },
];

const trim = (v: string) => v.replace(/\/+$/, '');
const originOf = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

/** The model gateway the release's definitions call (devnet's inference gateway). */
export const RELEASE_MODEL_GATEWAY = originOf(RELEASE_EXAMPLES[0].def.model.base_url);

/**
 * `def` with its model on the inference gateway at `gatewayUrl`, the path kept (`…/anthropic`); `def` itself
 * without a gateway, or when its model is not on the release's gateway (a definition of your own).
 */
export function onModelGateway(def: AgentDefinition, gatewayUrl: string): AgentDefinition {
  const gateway = trim(gatewayUrl);
  const from = originOf(def.model.base_url);
  if (!gateway || !from || from !== RELEASE_MODEL_GATEWAY) return def;
  return { ...def, model: { ...def.model, base_url: `${gateway}${def.model.base_url.slice(from.length)}` } };
}

/** The examples on this console's cluster. */
export const AGENT_EXAMPLES: AgentExample[] = RELEASE_EXAMPLES.map((e) => ({
  ...e,
  def: onModelGateway(e.def, inferenceConfig.gatewayUrl),
}));

/** The shell line that downloads the examples from the release. */
export const EXAMPLES_DOWNLOAD = `gh release download ${EXAMPLES_RELEASE} -R Cerebellum-Network/ddc-node ${RELEASE_EXAMPLES.map(
  (e) => `-p ${e.file}`,
).join(' ')}`;

/**
 * The shell line that points the downloaded examples at the models of the cluster whose inference gateway is
 * `gatewayUrl` (perl, the same on macOS and Linux); '' on the release's own gateway.
 */
export function examplesOnGateway(gatewayUrl: string = inferenceConfig.gatewayUrl): string {
  const origin = originOf(gatewayUrl);
  if (!origin || origin === RELEASE_MODEL_GATEWAY) return '';
  const from = RELEASE_MODEL_GATEWAY.replace(/[.]/g, '\\.');
  return `perl -pi -e 's#${from}#${trim(gatewayUrl)}#' ${RELEASE_EXAMPLES.map((e) => e.file).join(' ')}`;
}
