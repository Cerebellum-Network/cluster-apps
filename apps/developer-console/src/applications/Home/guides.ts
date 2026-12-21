/**
 * The two first-run guides Home offers (call a model, run an agent), and what
 * Home shows once the account has used something. Pure, unit-tested.
 *
 * The agent guide's commands are the docs' "Run an agent in a sandbox" with
 * the model key stored once in the bucket (`cere secret set ddc-inference
 * --from-login`, reference/cli.md), so the developer pastes no key. The model is
 * on the cluster's inference API, `https://api.<domain>/inference`, at its
 * Anthropic-compatible base URL `…/inference/anthropic`, and the key is bound
 * to its host with `--host`, whichever host the CLI would pick by default.
 */
import { inferenceUrl } from '~/cluster/clusterDomain';
import { cliLogin } from '~/compute/cliLogin';
import type { Sandbox } from '~/compute/types';

export type GuideId = 'inference' | 'agent';

export interface GuideCard {
  id: GuideId;
  title: string;
  description: string;
  time: string;
}

export const GUIDE_CARDS: GuideCard[] = [
  {
    id: 'inference',
    title: 'Inference API',
    description: 'Call open models with the OpenAI or Anthropic SDK, or point Claude Code and your editor at them.',
    time: 'About 5 minutes',
  },
  {
    id: 'agent',
    title: 'Deploy an agent',
    description: 'Run an agent in an isolated sandbox, then bring your own. Its model key stays outside the sandbox.',
    time: 'About 10 minutes',
  },
];

/** The guide a `?guide=` value names; null for none or an unknown one. */
export const guideParam = (v: string | null): GuideId | null => (v === 'inference' || v === 'agent' ? v : null);

/** The docs' example agent: a LangGraph agent that answers questions about Python packages. */
export const AGENT_IMAGE = 'cerebellumnetwork/ddc-example-langgraph-agent:0.1.18';
const AGENT_IMAGE_NAME = 'ddc-example-langgraph-agent';
/** The example's own name (its definition, examples/agents/langgraph.json in ddc-node): its runs carry `agent=<name>`. */
export const AGENT_NAME = 'langgraph';
export const AGENT_QUESTION = 'What is the latest release of langgraph on PyPI and how many days ago was it uploaded?';
/** The model the docs' example uses when the cluster lists no chat model. */
export const AGENT_MODEL = 'glm-5.3';
/** The bucket secret the CLI stores the login as (`--from-login`). */
export const MODEL_SECRET = 'ddc-inference';

export const CLI_INSTALL = `pip install cere\n${cliLogin()}`;

/** The model key from the login, sent only to the host of the inference API at `inferenceApiUrl`. */
export function cliSecret(inferenceApiUrl: string): string {
  const host = hostOf(inferenceApiUrl).replace(/:\d+$/, '');
  return `cere secret set ${MODEL_SECRET} --from-login${host ? ` --host ${host}` : ''}`;
}

/** The host (and port) of a URL; the URL itself when it does not parse. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  }
}

/** The path of a URL, without a trailing slash; '' when it does not parse or is the root. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/** The file the example agent writes its answer to. */
export const AGENT_OUTPUT = '/workspace/output.md';

/**
 * The example agent's run, as the CLI and as Python, against this cluster's
 * inference API (`inferenceApiUrl`, `https://api.<domain>/inference`): the
 * model is its Anthropic-compatible base URL (`…/inference/anthropic`), and the
 * run may POST under the inference API's path, with the model key added. The
 * agent is the sandbox's main command, so its events are the sandbox's logs
 * (the console's Logs tab, `cere sandbox logs`), kept 10 minutes after it ends,
 * and the sandbox ends, and stops billing, when the agent exits (or at
 * --timeout). Its answer file is retained, readable for 24 hours. An `exec` would print the events to the
 * terminal only and leave the sandbox idle on `sleep infinity` until its timeout.
 */
export function agentCommands(inferenceApiUrl: string, model: string = AGENT_MODEL): { cli: string; python: string } {
  const host = hostOf(inferenceApiUrl);
  const path = pathOf(inferenceApiUrl);
  const base = inferenceUrl(inferenceApiUrl, 'anthropic');
  const cli = [
    `ID=$(cere sandbox create --image ${AGENT_IMAGE} --timeout 600 -q \\`,
    `  --label agent=${AGENT_NAME} \\`,
    `  --allow ${host}:POST:${path}/:${MODEL_SECRET} \\`,
    `  --allow pypi.org:GET:/pypi/ \\`,
    `  --env ANTHROPIC_BASE_URL=${base} \\`,
    `  --env ANTHROPIC_API_KEY=placeholder \\`,
    `  --env DDC_MODEL=${model} \\`,
    `  --retain ${AGENT_OUTPUT} \\`,
    `  -- /app/entrypoint.sh python /app/agent.py \\`,
    `  "${AGENT_QUESTION}")`,
    '',
    'cere sandbox logs $ID',
  ].join('\n');
  const python = [
    'import cere',
    '',
    `API = "${host}"`,
    '',
    'sb = cere.Sandbox.create(',
    '    "/app/entrypoint.sh", "python", "/app/agent.py",',
    `    "${AGENT_QUESTION}",`,
    `    image="${AGENT_IMAGE}",`,
    '    timeout=600,',
    `    labels={"agent": "${AGENT_NAME}"},`,
    `    env={"ANTHROPIC_BASE_URL": f"https://{API}${pathOf(base)}",`,
    '         "ANTHROPIC_API_KEY": "placeholder",',
    `         "DDC_MODEL": "${model}"},`,
    `    egress=[cere.Allow(API, ["POST"], path_prefix="${path}/", credential="${MODEL_SECRET}"),`,
    '            cere.Allow("pypi.org", ["GET"], path_prefix="/pypi/")],',
    `    retain=["${AGENT_OUTPUT}"],`,
    ')',
    'print("sandbox:", sb.object_id)',
    'for stream, text in sb.logs():',
    '    print(text, end="")',
  ].join('\n');
  return { cli, python };
}

/** A sandbox of the docs' example agent. */
export const isExampleAgent = (s: Pick<Sandbox, 'image'>): boolean => s.image.ref.includes(AGENT_IMAGE_NAME);

/**
 * The newest example-agent sandbox created at or after `since` (ms), so the
 * guide marks the run the developer just started, not one from last week.
 */
export function newestExampleRun<T extends Pick<Sandbox, 'image' | 'created_at'>>(items: T[], since: number): T | null {
  let best: T | null = null;
  for (const s of items) {
    const at = Date.parse(s.created_at);
    if (!isExampleAgent(s) || !(at >= since)) continue;
    if (!best || at > Date.parse(best.created_at)) best = s;
  }
  return best;
}

/** What Home shows: the guides before anything is used, the account's overview after. */
export type HomeMode = 'start' | 'overview';

/**
 * Overview once the account has used anything: a sandbox (any, ended ones
 * included), any inference metered this month, or a charge on its balance. A
 * mode once seen sticks (`seen`), so a slow read never flips Home back to the
 * guides.
 */
export function homeMode(signals: {
  seen: boolean;
  sandboxes: number | null;
  inferenceUnits: number | null;
  chargedCents: number | null;
}): HomeMode {
  if (signals.seen) return 'overview';
  if ((signals.sandboxes ?? 0) > 0) return 'overview';
  if ((signals.inferenceUnits ?? 0) > 0) return 'overview';
  if ((signals.chargedCents ?? 0) > 0) return 'overview';
  return 'start';
}

const SEEN_KEY = 'dc-home:used';

/** Whether this account has been seen using the console (localStorage; false when blocked). */
export function readSeen(account: string | null): boolean {
  if (!account) return false;
  try {
    return localStorage.getItem(`${SEEN_KEY}:${account}`) === '1';
  } catch {
    return false;
  }
}

export function writeSeen(account: string | null): void {
  if (!account) return;
  try {
    localStorage.setItem(`${SEEN_KEY}:${account}`, '1');
  } catch {
    /* ignore: Home then decides from the reads again next time */
  }
}
