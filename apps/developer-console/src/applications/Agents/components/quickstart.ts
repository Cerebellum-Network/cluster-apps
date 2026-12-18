/**
 * The agents quickstart: the example definitions from the CLI's release, their
 * model key, and one run, from a terminal and from the Python SDK (ddc-node
 * `packages/sdk/python`: `cere.Secret.set_from_login`, `cere.Agent.from_file`,
 * `agent.run` → `AgentResult` with `output` and `error`). Installing and
 * signing in (`pip install cere`, `cere login`) are the Sandboxes quickstart's.
 *
 * The release's definitions call devnet's models; off devnet the download is
 * followed by the line that points them at this cluster's (examplesOnGateway).
 */
import { MODEL_KEY_SECRET } from '../../Sandboxes/components/TokenSecretButton';
import { AGENT_EXAMPLES, EXAMPLES_DOWNLOAD, examplesOnGateway } from '../examples';

const research = AGENT_EXAMPLES[0];

/** Download the examples, and on another cluster than the release's, point their model at this one's. */
export function examplesSetup(gatewayUrl?: string): string {
  const onCluster = examplesOnGateway(gatewayUrl);
  return [
    "# The example definitions: assets of the CLI's release",
    EXAMPLES_DOWNLOAD,
    ...(onCluster ? ["# They call devnet's models: point them at this cluster's", onCluster] : []),
  ].join('\n');
}

export const AGENTS_QUICKSTART_SHELL = `${examplesSetup()}

# Their model key: the token you logged in with (calls bill to your bucket)
cere secret set ${MODEL_KEY_SECRET} --from-login

# One run = one sandbox; the agent's output is kept
cere agent run -f ${research.file} "${research.input}"
cere agent runs`;

export const AGENTS_QUICKSTART_PYTHON_SETUP = examplesSetup();

export const AGENTS_QUICKSTART_PYTHON = `import cere

cere.Secret.set_from_login("${MODEL_KEY_SECRET}")  # the examples' model key

agent = cere.Agent.from_file("${research.file}")
res = agent.run("${research.input}",
                on_event=lambda name, fields: print(name, fields))
print(res.error or res.output)`;
