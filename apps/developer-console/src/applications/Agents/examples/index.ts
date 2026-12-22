/**
 * The example agents: the `*.json` assets of the CLI's release (ddc-node
 * `cli/v0.1.15`, from `examples/agents/` at the tagged commit), byte for byte in
 * these files but for `model.base_url`. Update them with the release: download
 * the assets over these files, then set `model.base_url` again. Each input is a
 * question the example's tools and allowed hosts can answer.
 *
 * Their model is on a cluster's inference API, at its Anthropic-compatible base
 * URL `https://api.<domain>/inference/anthropic` (devnet's in these files; the
 * release's assets still name an older address). The console runs and shows
 * them on its own cluster: the same definition with the model on this
 * cluster's inference API (`onClusterModel`), whose key is the token the CLI
 * signed in with. The release's `langgraph.json` is left out:
 * LangGraph is a framework, not an agent to show.
 */
import { validateAgentDefinition, type AgentDefinition } from '~/compute/agentDefinition';
import { anthropicBaseUrl } from '~/inference/gateway';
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

/** The examples as these files have them: the model on devnet's inference API. */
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

/** The model's base URL in these files: devnet's inference API. */
export const EXAMPLES_MODEL_URL = RELEASE_EXAMPLES[0].def.model.base_url;

/**
 * `def` with its model at the Anthropic-compatible base URL `modelBaseUrl` (`https://api.<domain>/inference/anthropic`);
 * `def` itself without one, or when its model is not the examples' (a definition of your own).
 */
export function onClusterModel(def: AgentDefinition, modelBaseUrl: string): AgentDefinition {
  const url = trim(modelBaseUrl);
  if (!url || def.model.base_url !== EXAMPLES_MODEL_URL || url === def.model.base_url) return def;
  return { ...def, model: { ...def.model, base_url: url } };
}

/** The examples on this console's cluster. */
export const AGENT_EXAMPLES: AgentExample[] = RELEASE_EXAMPLES.map((e) => ({
  ...e,
  def: onClusterModel(e.def, anthropicBaseUrl()),
}));

/** The shell line that downloads the examples from the release. */
export const EXAMPLES_DOWNLOAD = `gh release download ${EXAMPLES_RELEASE} -R Cerebellum-Network/ddc-node ${RELEASE_EXAMPLES.map(
  (e) => `-p ${e.file}`,
).join(' ')}`;

/**
 * The shell lines that point the downloaded examples' model at the Anthropic-compatible base URL `modelBaseUrl`
 * (`https://api.<domain>/inference/anthropic`): one sets each file's `base_url` (perl, the same on macOS and Linux),
 * and the next checks each file now has it, so that a rewrite that matched nothing (no perl, or the release's JSON
 * written differently) says so instead of leaving the files on another cluster. The release's assets name an older
 * address, so the lines are there on every cluster; '' without an inference API.
 */
export function examplesOnCluster(modelBaseUrl: string = anthropicBaseUrl()): string {
  const url = trim(modelBaseUrl);
  if (!url) return '';
  const files = RELEASE_EXAMPLES.map((e) => e.file).join(' ');
  return [
    `perl -pi -e 's#"base_url": "[^"]*"#"base_url": "${url}"#' ${files}`,
    `for f in ${files}; do grep -qF '"base_url": "${url}"' "$f" || echo "$f: base_url not set, edit it by hand" >&2; done`,
  ].join('\n');
}
