import { afterEach, describe, expect, it, vi } from 'vitest';

import { cliLogin } from './cliLogin';

const DEV = 'https://api.compute.dev.ddcdragon.com';
const TEST = 'https://agent-gateway.compute.test.ddcdragon.com';

describe('cliLogin', () => {
  it('is plain on the gateway the CLI signs in to by default, under either of its names', () => {
    expect(cliLogin('', DEV)).toBe('cere login');
    expect(cliLogin('', `${DEV}/`)).toBe('cere login');
    expect(cliLogin('', 'https://agent-gateway.compute.dev.ddcdragon.com')).toBe('cere login');
    expect(cliLogin('--no-browser', DEV)).toBe('cere login --no-browser');
  });

  it('names the gateway on any other network', () => {
    expect(cliLogin('', TEST)).toBe(`cere login --api-url ${TEST}`);
    expect(cliLogin('--no-browser', TEST)).toBe(`cere login --no-browser --api-url ${TEST}`);
    expect(cliLogin('', 'http://localhost:8083')).toBe('cere login --api-url http://localhost:8083');
  });

  it('is plain where the console has no gateway to name', () => {
    expect(cliLogin('', '')).toBe('cere login');
  });
});

describe('the commands a console prints', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** Every install-and-sign-in block, as a console with this `/config.js` prints it. */
  async function printed(gatewayUrl: string) {
    vi.stubGlobal('window', { __RUNTIME_CONFIG__: { compute: { gatewayUrl } } });
    vi.resetModules();
    const quickstart = await import('~/applications/Sandboxes/components/quickstart');
    const guides = await import('~/applications/Home/guides');
    return [quickstart.QUICKSTART_CLI, quickstart.QUICKSTART_PYTHON_SETUP, guides.CLI_INSTALL];
  }

  it('sign in to the console’s own gateway, in the CLI tab, the Python tab and the agent guide', async () => {
    for (const block of await printed(TEST)) expect(block.split('\n')[1]).toBe(`cere login --api-url ${TEST}`);
  });

  it('stay as the docs have them on the default gateway', async () => {
    for (const block of await printed(DEV)) expect(block.split('\n')[1]).toBe('cere login');
  });
});
