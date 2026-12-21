// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentSetupRow } from './AgentSetup';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOCS = 'https://docs.compute.dev.ddcdragon.com';
const PROMPT = `Set up Cere for me: fetch and follow ${DOCS}/agent-setup.md`;

let root: Root;
let host: HTMLElement;
let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

describe('AgentSetupRow', () => {
  it('shows the prompt in one row and copies it', async () => {
    act(() => root.render(<AgentSetupRow docs={DOCS} domain="" />));
    expect(host.textContent).toContain(PROMPT);
    expect(host.textContent).toContain('Using Claude Code, Cursor or Codex?');
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain(`${DOCS}/get-started/coding-agent/`);
    await act(async () => button('Copy').click());
    expect(writeText).toHaveBeenCalledWith(PROMPT);
    expect(host.textContent).toContain('Copied');
  });

  it('opens the network’s docs on the console’s cluster, in the prompt and the link', async () => {
    act(() => root.render(<AgentSetupRow docs={DOCS} domain="test.dragon-2.xyz" />));
    const prompt = `Set up Cere for me: fetch and follow ${DOCS}/md/test.dragon-2.xyz/agent-setup.md`;
    expect(host.textContent).toContain(prompt);
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain(`${DOCS}/get-started/coding-agent/?cluster=test.dragon-2.xyz`);
    await act(async () => button('Copy').click());
    expect(writeText).toHaveBeenCalledWith(prompt);
  });

  it('renders nothing on a network without docs', () => {
    act(() => root.render(<AgentSetupRow docs="" />));
    expect(host.innerHTML).toBe('');
  });
});
