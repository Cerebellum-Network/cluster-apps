import { describe, expect, it } from 'vitest';

import { agentSetupFile, agentSetupGuide, agentSetupPrompt, docsPage, docsUrl, NETWORK_DOCS_URL } from './docsConfig';

describe('docsUrl', () => {
  it('is the network’s one docs site when nothing is configured, whatever the cluster', () => {
    expect(NETWORK_DOCS_URL).toBe('https://docs.compute.dev.ddcdragon.com');
    expect(docsUrl()).toBe(NETWORK_DOCS_URL);
    expect(docsUrl('')).toBe(NETWORK_DOCS_URL);
  });

  it('takes the configured URL, without a trailing slash', () => {
    expect(docsUrl('https://docs.cere.network/')).toBe('https://docs.cere.network');
    expect(docsUrl('http://localhost:4321')).toBe('http://localhost:4321');
  });
});

describe('docsPage', () => {
  it('opens a page on the console’s cluster', () => {
    expect(docsPage(NETWORK_DOCS_URL, '/sandboxes/credentials/', 'test.dragon-2.xyz')).toBe(
      'https://docs.compute.dev.ddcdragon.com/sandboxes/credentials/?cluster=test.dragon-2.xyz',
    );
    expect(docsPage('https://docs.compute.dev.ddcdragon.com/', undefined, 'test.dragon-2.xyz')).toBe(
      'https://docs.compute.dev.ddcdragon.com/?cluster=test.dragon-2.xyz',
    );
    expect(docsPage('https://d.example.com', '/a/?x=1#part', 'test.dragon-2.xyz')).toBe(
      'https://d.example.com/a/?x=1&cluster=test.dragon-2.xyz#part',
    );
  });

  it('is the bare page without a domain, and nothing without docs', () => {
    expect(docsPage('https://docs.example.com', '/a/')).toBe('https://docs.example.com/a/');
    expect(docsPage('', '/a/', 'test.dragon-2.xyz')).toBe('');
  });
});

describe('agentSetupPrompt', () => {
  it('points the agent at the setup steps of the console’s cluster, a file of its own on the docs', () => {
    expect(agentSetupFile(NETWORK_DOCS_URL, 'test.dragon-2.xyz')).toBe(
      'https://docs.compute.dev.ddcdragon.com/md/test.dragon-2.xyz/agent-setup.md',
    );
    expect(agentSetupPrompt(NETWORK_DOCS_URL, 'test.dragon-2.xyz')).toBe(
      'Set up Cere for me: fetch and follow https://docs.compute.dev.ddcdragon.com/md/test.dragon-2.xyz/agent-setup.md',
    );
    expect(agentSetupPrompt(`${NETWORK_DOCS_URL}/`, 'compute.test.ddcdragon.com')).toContain(
      '/md/compute.test.ddcdragon.com/agent-setup.md',
    );
  });

  it('names the cluster in the path, not in a query a static file ignores', () => {
    const prompt = agentSetupPrompt(NETWORK_DOCS_URL, 'test.dragon-2.xyz');
    expect(new URL(prompt.split(' ').pop()!).pathname).toContain('/test.dragon-2.xyz/');
    expect(prompt).not.toContain('?');
  });

  it('tells the clusters apart on the one docs site', () => {
    expect(agentSetupPrompt(NETWORK_DOCS_URL, 'compute.test.ddcdragon.com')).not.toBe(
      agentSetupPrompt(NETWORK_DOCS_URL, 'test.dragon-2.xyz'),
    );
  });

  it('keeps ?cluster= on the docs page that explains the prompt', () => {
    expect(agentSetupGuide(NETWORK_DOCS_URL, 'test.dragon-2.xyz')).toBe(
      'https://docs.compute.dev.ddcdragon.com/get-started/coding-agent/?cluster=test.dragon-2.xyz',
    );
  });

  it('names no cluster when the console knows none', () => {
    expect(agentSetupPrompt(NETWORK_DOCS_URL)).toBe(
      'Set up Cere for me: fetch and follow https://docs.compute.dev.ddcdragon.com/agent-setup.md',
    );
    expect(agentSetupGuide(NETWORK_DOCS_URL)).toBe('https://docs.compute.dev.ddcdragon.com/get-started/coding-agent/');
  });

  it('offers nothing without docs', () => {
    expect(agentSetupFile('')).toBe('');
    expect(agentSetupPrompt('')).toBe('');
    expect(agentSetupGuide('')).toBe('');
  });
});
