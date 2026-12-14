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
});

const button = (label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

describe('AgentSetupCard', () => {
  it('shows the setup prompt and copies it', async () => {
    act(() => root.render(<AgentSetupCard docs={DOCS} />));
    expect(host.textContent).toContain(PROMPT);
    expect(host.querySelector('a')?.getAttribute('href')).toBe(`${DOCS}/get-started/coding-agent/`);
    await act(async () => button('Copy').click());
    expect(writeText).toHaveBeenCalledWith(PROMPT);
    expect(host.textContent).toContain('Setup prompt copied');
  });

  it('renders nothing on a network without docs', () => {
    act(() => root.render(<AgentSetupCard docs="" />));
    expect(host.innerHTML).toBe('');
  });
});

describe('AgentSetupButton', () => {
  it('copies the prompt and says so', async () => {
    act(() => root.render(<AgentSetupButton docs={DOCS} />));
    await act(async () => button('Set up your coding agent').click());
    expect(writeText).toHaveBeenCalledWith(PROMPT);
    expect(button('Setup prompt copied')).toBeTruthy();
  });

  it('renders nothing on a network without docs', () => {
    act(() => root.render(<AgentSetupButton docs="" />));
    expect(host.innerHTML).toBe('');
  });
});
