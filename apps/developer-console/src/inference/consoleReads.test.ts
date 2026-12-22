import { afterEach, describe, expect, it, vi } from 'vitest';

import { anthropicBaseUrl, listModels, openAiBaseUrl } from './gateway';
import { getLimits, queryMetrics } from './metricsApi';

// A deployment whose config.js names the inference API itself as `inference.gatewayUrl`, with no other change.
vi.mock('./inferenceConfig', () => ({
  inferenceConfig: {
    gatewayUrl: 'https://api.test.dragon-2.xyz/inference',
    apiUrl: 'https://api.test.dragon-2.xyz/inference',
    modelsCdnUrl: 'https://cdn.example.com',
  },
}));

const calls: string[] = [];
const fetchStub = vi.fn(async (url: string | URL | Request) => {
  calls.push(String(url));
  return new Response(JSON.stringify({ models: [], data: { result: [] } }), { status: 200 });
});

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

describe('the console’s own reads', () => {
  it('are <gatewayUrl>/api/v1/…, so gatewayUrl may be https://api.<domain>/inference', async () => {
    vi.stubGlobal('fetch', fetchStub);
    await listModels();
    await getLimits('key');
    await queryMetrics('key', { metric: 'inference_gateway_requests_total' });
    expect(calls).toEqual([
      'https://api.test.dragon-2.xyz/inference/api/v1/models',
      'https://api.test.dragon-2.xyz/inference/api/v1/limits',
      'https://api.test.dragon-2.xyz/inference/api/v1/metrics?metric=inference_gateway_requests_total',
    ]);
  });

  it('and the base URLs developers are shown stay the gateway’s APIs under the same inference API', () => {
    expect(openAiBaseUrl()).toBe('https://api.test.dragon-2.xyz/inference/openai/v1');
    expect(anthropicBaseUrl()).toBe('https://api.test.dragon-2.xyz/inference/anthropic');
  });
});
