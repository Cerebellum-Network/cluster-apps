import { describe, expect, it } from 'vitest';

import {
  AGENT_IMAGE,
  AGENT_NAME,
  AGENT_OUTPUT,
  agentCommands,
  guideParam,
  homeMode,
  hostOf,
  isExampleAgent,
  newestExampleRun,
} from './guides';

const GW = 'https://inference-gateway.compute.dev.ddcdragon.com';

describe('agentCommands', () => {
  it('runs the docs example against this gateway, with the stored model key', () => {
    const { cli, python } = agentCommands(GW, 'glm-5.3');
    expect(cli).toContain(`--image ${AGENT_IMAGE}`);
    expect(cli).toContain('--allow inference-gateway.compute.dev.ddcdragon.com:POST:/anthropic/:ddc-inference');
    expect(cli).toContain('--env ANTHROPIC_BASE_URL=https://inference-gateway.compute.dev.ddcdragon.com/anthropic');
    expect(cli).toContain('--env DDC_MODEL=glm-5.3');
    expect(python).toContain('GATEWAY = "inference-gateway.compute.dev.ddcdragon.com"');
    expect(python).toContain('credential="ddc-inference"');
  });

  it('runs the agent as the main command, so its events are the sandbox logs and it ends with the agent', () => {
    const { cli, python } = agentCommands(GW);
    expect(cli).toContain('  -- /app/entrypoint.sh python /app/agent.py \\\n');
    expect(cli).toContain('--timeout 600');
    expect(cli).toContain(`--retain ${AGENT_OUTPUT}`);
    expect(cli).toMatch(/\ncere sandbox logs \$ID$/);
    expect(cli).not.toContain('sandbox exec');
    expect(python).toContain('sb = cere.Sandbox.create(\n    "/app/entrypoint.sh", "python", "/app/agent.py",');
    expect(python).toContain(`retain=["${AGENT_OUTPUT}"]`);
    expect(python).toContain('for stream, text in sb.logs():');
    expect(python).not.toContain('sb.exec');
  });

  it('labels the run with the example’s own name, before the command the sandbox runs', () => {
    // The name of the docs' example, ddc-node examples/agents/langgraph.json.
    expect(AGENT_NAME).toBe('langgraph');
    const { cli, python } = agentCommands(GW);
    expect(cli.split('  -- ')[0]).toContain('  --label agent=langgraph \\\n');
    expect(python).toContain('    labels={"agent": "langgraph"},\n');
  });

  it('puts no key on a command line', () => {
    const { cli, python } = agentCommands(GW);
    expect(cli).not.toMatch(/Bearer|sk-|--bearer/);
    expect(cli).toContain('ANTHROPIC_API_KEY=placeholder');
    expect(python).toContain('"ANTHROPIC_API_KEY": "placeholder"');
  });

  it('takes a gateway URL with a path or a trailing slash', () => {
    expect(hostOf(`${GW}/`)).toBe('inference-gateway.compute.dev.ddcdragon.com');
    expect(hostOf('not a url/x')).toBe('not a url');
  });
});

describe('newestExampleRun', () => {
  const sb = (ref: string, created_at: string) => ({ image: { ref }, created_at }) as never;
  it('finds the newest example run started since the guide opened', () => {
    const since = Date.parse('2026-12-15T10:00:00Z');
    const items = [
      sb(AGENT_IMAGE, '2026-12-15T09:00:00Z'),
      sb('python:3.12-slim', '2026-12-15T10:05:00Z'),
      sb(AGENT_IMAGE, '2026-12-15T10:01:00Z'),
      sb(AGENT_IMAGE, '2026-12-15T10:03:00Z'),
    ];
    expect(newestExampleRun(items, since)).toBe(items[3]);
    expect(newestExampleRun(items.slice(0, 2), since)).toBeNull();
    expect(isExampleAgent(items[1])).toBe(false);
  });
});

describe('homeMode', () => {
  const none = { seen: false, sandboxes: null, inferenceUnits: null, chargedCents: null };
  it('shows the guides until something is used', () => {
    expect(homeMode(none)).toBe('start');
    expect(homeMode({ ...none, sandboxes: 0, inferenceUnits: 0, chargedCents: 0 })).toBe('start');
  });
  it('shows the overview after a sandbox, metered inference or a charge, and keeps it', () => {
    expect(homeMode({ ...none, sandboxes: 1 })).toBe('overview');
    expect(homeMode({ ...none, inferenceUnits: 0.5 })).toBe('overview');
    expect(homeMode({ ...none, chargedCents: 3 })).toBe('overview');
    expect(homeMode({ ...none, seen: true })).toBe('overview');
  });
});

describe('guideParam', () => {
  it('names the two guides only', () => {
    expect(guideParam('agent')).toBe('agent');
    expect(guideParam('inference')).toBe('inference');
    expect(guideParam('storage')).toBeNull();
    expect(guideParam(null)).toBeNull();
  });
});
