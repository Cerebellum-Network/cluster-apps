/**
 * The agents quickstart: the example definitions from the CLI's release, their
 * model key, and one run, from a terminal and from the Python SDK (ddc-node
 * `packages/sdk/python`: `cere.Secret.set_from_login`, `cere.Agent.from_file`,
 * `agent.run` → `AgentResult` with `output` and `error`). Installing and
 * signing in (`pip install cere`, `cere login`) are the Sandboxes quickstart's.
 *
 * The download is followed by the line that points the definitions' model at
 * this cluster's inference API (examplesOnCluster), and the model key is bound
 * to that API's host, `api.<domain>`, with `--host` (`hosts=`), whichever host
 * the CLI binds `--from-login` to by default.
 */
import { anthropicBaseUrl } from '~/inference/gateway';
import { inferenceConfig } from '~/inference/inferenceConfig';
import { MODEL_KEY_SECRET } from '../../Sandboxes/components/TokenSecretButton';
import { AGENT_EXAMPLES, EXAMPLES_DOWNLOAD, examplesOnCluster } from '../examples';

const research = AGENT_EXAMPLES[0];

/** The host of a URL; '' when it does not parse. */
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/** Download the examples, and point their model at this cluster's inference API (its Anthropic base URL `modelBaseUrl`). */
export function examplesSetup(modelBaseUrl: string = anthropicBaseUrl()): string {
  const onCluster = examplesOnCluster(modelBaseUrl);
  return [
    "# The example definitions: assets of the CLI's release",
    EXAMPLES_DOWNLOAD,
    ...(onCluster ? ["# Point their model at this cluster's inference API", onCluster] : []),
  ].join('\n');
}

/** `cere secret set <name> --from-login`, sent only to the inference API's host. */
export function cliModelKey(inferenceApiUrl: string = inferenceConfig.apiUrl, name = MODEL_KEY_SECRET): string {
  const host = hostOf(inferenceApiUrl);
  return `cere secret set ${name} --from-login${host ? ` --host ${host}` : ''}`;
}

/** `cere.Secret.set_from_login(<name>)`, sent only to the inference API's host (its argument on a line of its own). */
export function pythonModelKey(inferenceApiUrl: string = inferenceConfig.apiUrl, name = MODEL_KEY_SECRET): string {
  const host = hostOf(inferenceApiUrl);
  const call = 'cere.Secret.set_from_login(';
  return host ? `${call}"${name}",\n${' '.repeat(call.length)}hosts=["${host}"])` : `${call}"${name}")`;
}

export const AGENTS_QUICKSTART_SHELL = `${examplesSetup()}

# Their model key: the token you logged in with (calls bill to your bucket)
${cliModelKey()}

# One run = one sandbox; the agent's output is kept
cere agent run -f ${research.file} "${research.input}"
cere agent runs`;

export const AGENTS_QUICKSTART_PYTHON_SETUP = examplesSetup();

export const AGENTS_QUICKSTART_PYTHON = `import cere

# The examples' model key, sent only to this cluster's inference API
${pythonModelKey()}

agent = cere.Agent.from_file("${research.file}")
res = agent.run("${research.input}",
                on_event=lambda name, fields: print(name, fields))
print(res.error or res.output)`;
