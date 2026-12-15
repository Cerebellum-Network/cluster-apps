// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGENT_PROMPTS, GUIDES, homeGuides } from './content';
import { AgentPrompts, Guides } from './HomePage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOCS = 'https://docs.compute.dev.ddcdragon.com';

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

describe('homeGuides', () => {
  it('links every guide on the docs site, with or without a trailing slash', () => {
    expect(homeGuides(DOCS).map((g) => g.href)).toEqual(GUIDES.map((g) => `${DOCS}/${g.path}`));
    expect(homeGuides(`${DOCS}/`)[0].href).toBe(`${DOCS}/quickstart/`);
  });

  it('has none without docs', () => {
    expect(homeGuides(undefined)).toEqual([]);
    expect(homeGuides('')).toEqual([]);
  });
});

describe('Guides', () => {
  it('shows each guide as a link that opens the docs page', () => {
    act(() => root.render(<Guides docs={DOCS} />));
    const hrefs = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`${DOCS}/sandboxes/run-an-agent/`);
    expect(hrefs).toContain(DOCS);
    expect(host.textContent).toContain('Speech, audio and images');
  });

  it('points at the developer docs on a network without a docs site', () => {
    act(() => root.render(<Guides docs="" />));
    expect(host.querySelectorAll('a').length).toBeGreaterThan(0);
    expect(host.textContent).toContain('developer docs');
  });
});

describe('AgentPrompts', () => {
  it('copies a prompt', async () => {
    act(() => root.render(<AgentPrompts />));
    expect(host.textContent).toContain(AGENT_PROMPTS[0].prompt);
    const copy = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Copy') as HTMLButtonElement;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith(AGENT_PROMPTS[0].prompt);
    expect(host.textContent).toContain('Copied');
  });
});
