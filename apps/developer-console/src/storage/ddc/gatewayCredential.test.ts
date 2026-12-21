// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CefSigner } from '@cef-ai/wallet';

import type { GatewayClient } from './gatewayClient';

// A signer that records what it signed; the registration body is what matters here.
const signed: string[] = [];
const fakeSigner = {
  publicKey: new Uint8Array(32).fill(1),
  type: 'ed25519',
  describing() {
    return fakeSigner;
  },
  async sign(bytes: Uint8Array) {
    signed.push(new TextDecoder().decode(bytes));
    return new Uint8Array(64);
  },
};
vi.mock('./signer', () => ({ createDdcSigner: () => fakeSigner }));

const { registerGatewayCredential, getOrCreateDeviceId } = await import('./gatewayCredential');

const registerCredentials = vi.fn(async () => ({ accessKeyId: 'AK', secretAccessKey: 'SK', region: 'r' }));
const gateway = { registerCredentials } as unknown as GatewayClient;
const getSigner = () => ({}) as CefSigner;

beforeEach(() => {
  localStorage.clear();
  signed.length = 0;
  registerCredentials.mockClear();
});

describe('registerGatewayCredential (proxy-backed)', () => {
  it("the console's own credential: no delegation token, this device's id, a 30-day TTL, all in the signed body", async () => {
    await registerGatewayCredential(getSigner, gateway);
    const deviceId = getOrCreateDeviceId();
    expect(registerCredentials).toHaveBeenCalledWith(
      expect.objectContaining({
        delegationToken: '',
        label: 'developer-console',
        deviceId,
        expiresInSeconds: 30 * 24 * 60 * 60,
      }),
    );
    expect(JSON.parse(signed[0])).toEqual({
      delegation_token: '',
      label: 'developer-console',
      device_id: deviceId,
      expires_in_seconds: 30 * 24 * 60 * 60,
    });
  });

  it("a credential for another client goes without the device id, so the gateway never hands back the console's", async () => {
    await registerGatewayCredential(getSigner, gateway, 'cere-cli');
    expect(registerCredentials).toHaveBeenCalledWith(
      expect.objectContaining({ delegationToken: '', label: 'cere-cli', deviceId: undefined }),
    );
    expect(JSON.parse(signed[0])).not.toHaveProperty('device_id');
  });
});
