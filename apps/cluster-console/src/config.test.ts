import { afterEach, describe, expect, it, vi } from 'vitest';

/** config is read once, at import: each case imports it afresh under its own settings. */
const load = async () => {
  vi.resetModules();
  return (await import('./config')).config;
};

describe('config.chainUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('a build without one connects to no chain, never to devnet', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_CHAIN_URL', '');
    expect((await load()).chainUrl).toBeUndefined();
  });

  it('takes it from config.js first, then from VITE_CHAIN_URL', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_CHAIN_URL', 'wss://env.example/ws/');
    expect((await load()).chainUrl).toBe('wss://env.example/ws');
    vi.stubGlobal('window', { __RUNTIME_CONFIG__: { chainUrl: 'wss://runtime.example/ws' } });
    expect((await load()).chainUrl).toBe('wss://runtime.example/ws');
  });

  it('only local npm start falls back to devnet', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_CHAIN_URL', '');
    expect((await load()).chainUrl).toBe('wss://archive.devnet.cere.network/ws');
  });
});
