// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentSetupButton, AgentSetupCard } from './AgentSetup';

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

// The dialog renders in a portal on document.body, so look there, not only in host.
const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

describe('AgentSetupCard', () => {
  it('shows the prompt, what happens next, and copies the prompt', async () => {
    act(() => root.render(<AgentSetupCard docs={DOCS} />));
    expect(host.textContent).toContain(PROMPT);
    expect(host.textContent).toContain('What happens next');
    expect(host.textContent).toContain('approve the sign-in');
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain(`${DOCS}/get-started/coding-agent/#no-coding-agent-yet`);
    expect(links).toContain(`${DOCS}/get-started/coding-agent/#by-hand`);
    await act(async () => button('Copy prompt').click());
    expect(writeText).toHaveBeenCalledWith(PROMPT);
    expect(host.textContent).toContain('Prompt copied. Now paste it into your coding agent.');
  });

  it('renders nothing on a network without docs', () => {
    act(() => root.render(<AgentSetupCard docs="" />));
    expect(host.innerHTML).toBe('');
  });
});

describe('AgentSetupButton', () => {
  it('opens a dialog with the prompt and its steps instead of copying silently', async () => {
    act(() => root.render(<AgentSetupButton docs={DOCS} />));
    expect(document.body.textContent).not.toContain(PROMPT);
    await act(async () => button('Set up your coding agent').click());
    expect(writeText).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(PROMPT);
    expect(document.body.textContent).toContain('What happens next');
    await act(async () => button('Copy prompt').click());
    expect(writeText).toHaveBeenCalledWith(PROMPT);
  });

  it('renders nothing on a network without docs', () => {
    act(() => root.render(<AgentSetupButton docs="" />));
    expect(host.innerHTML).toBe('');
  });
});
