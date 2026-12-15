/**
 * The Home page's content: what to ask a coding agent once it is set up, and
 * the guides most people need first. The prompts are the example requests of
 * the Cere plugin's README and the docs' /agent-setup.md: keep the three the
 * same. The guides are pages of the developer docs, on the network's docs site.
 */

export type AgentPrompt = { title: string; prompt: string };

export const AGENT_PROMPTS: AgentPrompt[] = [
  {
    title: 'Voice',
    prompt: 'I need a voice agent that streams a transcript in real time and tells me who said what.',
  },
  {
    title: 'Camera',
    prompt: 'I need an agent that watches my camera and tells me when someone picks up the phone.',
  },
  {
    title: 'Reports',
    prompt: "Build me an agent that reads a public GitHub repo's open issues and writes a prioritised triage report.",
  },
  {
    title: 'Tools',
    prompt: 'Build an MCP server on Cere that answers questions about a URL, and add it to Claude Code.',
  },
];

export type Guide = { title: string; description: string; path: string };

/** Paths are the docs site's pages, with the trailing slash it serves them with. */
export const GUIDES: Guide[] = [
  {
    title: 'Quickstart',
    description: 'Install cere, sign in, run a command in a sandbox, store a file and call a model.',
    path: 'quickstart/',
  },
  {
    title: 'Run an agent in a sandbox',
    description: 'Allow the hosts it needs, run it, read its output, and pay only while it runs.',
    path: 'sandboxes/run-an-agent/',
  },
  {
    title: 'Call models',
    description: 'Chat, tools and streaming through the OpenAI- and Anthropic-compatible APIs.',
    path: 'inference/call-models/',
  },
  {
    title: 'Speech, audio and images',
    description: 'Speech to text, who spoke when, voice comparison, and images sent to a chat model.',
    path: 'inference/speech-audio-images/',
  },
  {
    title: 'Credentials',
    description: 'Give a sandbox API keys it never sees: the egress proxy adds them on the way out.',
    path: 'sandboxes/credentials/',
  },
  {
    title: 'Store files',
    description: 'Put, read and share objects in your bucket with the AWS CLI or boto3.',
    path: 'storage/quickstart/',
  },
];

/** The guides with their full URLs; none on a network without docs. */
export const homeGuides = (docs: string | undefined): (Guide & { href: string })[] =>
  docs ? GUIDES.map((g) => ({ ...g, href: `${docs.replace(/\/+$/, '')}/${g.path}` })) : [];
