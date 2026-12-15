import { describe, expect, it } from 'vitest';

import { agentSetupGuide, agentSetupPrompt, docsUrl, DOCS_BY_NETWORK } from './docsConfig';

describe('docsUrl', () => {
  it('follows the network when nothing is configured', () => {
    expect(docsUrl('devnet')).toBe('https://docs.compute.dev.ddcdragon.com');
    expect(docsUrl('devnet')).toBe(DOCS_BY_NETWORK.devnet);
  });

  it('has no docs for a network without its own, instead of another network’s', () => {
    expect(docsUrl('testnet')).toBe('');
    expect(docsUrl('mainnet')).toBe('');
  });

  it('reads no inherited keys as a network', () => {
    expect(docsUrl('constructor')).toBe('');
    expect(docsUrl('toString')).toBe('');
  });

  it('takes the configured URL over the default, without a trailing slash', () => {
    expect(docsUrl('testnet', 'https://docs.compute.test.ddcdragon.com/')).toBe(
      'https://docs.compute.test.ddcdragon.com',
    );
    expect(docsUrl('devnet', 'http://localhost:4321')).toBe('http://localhost:4321');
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
  });

  it('offers nothing without docs', () => {
    expect(agentSetupPrompt('')).toBe('');
    expect(agentSetupGuide('')).toBe('');
  });
});
