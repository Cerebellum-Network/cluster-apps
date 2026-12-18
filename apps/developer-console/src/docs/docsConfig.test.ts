import { describe, expect, it } from 'vitest';

import { agentSetupGuide, agentSetupPrompt, docsPage, docsUrl } from './docsConfig';

describe('docsUrl', () => {
  it('is the cluster’s own docs when nothing is configured', () => {
    expect(docsUrl('compute.dev.ddcdragon.com')).toBe('https://docs.compute.dev.ddcdragon.com');
    expect(docsUrl('test.dragon-2.xyz')).toBe('https://docs.test.dragon-2.xyz');
  });

  it('tells the two testnets apart', () => {
    expect(docsUrl('compute.test.ddcdragon.com')).toBe('https://docs.compute.test.ddcdragon.com');
    expect(docsUrl('compute.test.ddcdragon.com')).not.toBe(docsUrl('test.dragon-2.xyz'));
  });

  it('has no docs without a domain, instead of another cluster’s', () => {
    expect(docsUrl('')).toBe('');
  });

  it('takes the configured URL over the domain’s, without a trailing slash', () => {
    expect(docsUrl('test.dragon-2.xyz', 'https://docs.compute.dev.ddcdragon.com/')).toBe(
      'https://docs.compute.dev.ddcdragon.com',
    );
    expect(docsUrl('', 'http://localhost:4321')).toBe('http://localhost:4321');
  });
});

describe('docsPage', () => {
  it('opens a page on the console’s cluster', () => {
    expect(docsPage('https://docs.test.dragon-2.xyz', '/sandboxes/credentials/', 'test.dragon-2.xyz')).toBe(
      'https://docs.test.dragon-2.xyz/sandboxes/credentials/?cluster=test.dragon-2.xyz',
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
  it('points the agent at the docs’ setup steps', () => {
    expect(agentSetupPrompt('https://docs.compute.dev.ddcdragon.com')).toBe(
      'Set up Cere for me: fetch and follow https://docs.compute.dev.ddcdragon.com/agent-setup.md',
    );
    expect(agentSetupGuide('https://docs.compute.dev.ddcdragon.com')).toBe(
      'https://docs.compute.dev.ddcdragon.com/get-started/coding-agent/',
    );
    expect(agentSetupGuide('https://docs.test.dragon-2.xyz', 'test.dragon-2.xyz')).toBe(
      'https://docs.test.dragon-2.xyz/get-started/coding-agent/?cluster=test.dragon-2.xyz',
    );
  });

  it('offers nothing without docs', () => {
    expect(agentSetupPrompt('')).toBe('');
    expect(agentSetupGuide('')).toBe('');
  });
});
