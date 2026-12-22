import { describe, expect, it } from 'vitest';

import type { AgentDefinition } from '~/compute/agentDefinition';
import { consoleForModel, missingSecrets, onConsoleGateway, secretPurpose } from './definition';

/** The examples' model: devnet's inference API, at its Anthropic-compatible base URL. */
const EXAMPLE_MODEL_URL = 'https://api.compute.dev.ddcdragon.com/inference/anthropic';
/** The same model at the older address a definition may still name. */
const OLD_EXAMPLE_MODEL_URL = 'https://inference-gateway.compute.dev.ddcdragon.com/anthropic';

const def = {
  schema: 'cere.agent/v1',
  name: 'sre',
  harness: 'claude-code',
  image: 'cerebellumnetwork/ddc-agent-runner:0.1.0',
  model: {
    base_url: 'https://api.compute.test.ddcdragon.com/inference/anthropic',
    model: 'glm-5.3',
    credential: 'ddc-inference',
  },
  egress: {
    allow: [
      { host: 'api.github.com', methods: ['GET'], credential: 'github-readonly' },
      { host: 'github.com', methods: ['GET'] },
    ],
  },
} as unknown as AgentDefinition;

/** A devnet console's inference API (inferenceConfig.apiUrl). */
const DEVNET_API = 'https://api.compute.dev.ddcdragon.com/inference';

describe('secretPurpose', () => {
  it('says the model credential is an inference API key from the console of the model’s cluster', () => {
    expect(secretPurpose(def, 'ddc-inference', DEVNET_API)).toEqual({
      kind: 'model',
      name: 'ddc-inference',
      model: 'glm-5.3',
      baseUrl: 'https://api.compute.test.ddcdragon.com/inference/anthropic',
      host: 'api.compute.test.ddcdragon.com',
      sameConsole: false,
      console: 'https://developer.compute.test.ddcdragon.com',
    });
  });

  it('says a model on this console’s own inference API takes this console’s token', () => {
    const p = secretPurpose(def, 'ddc-inference', 'https://api.compute.test.ddcdragon.com/inference/');
    expect(p).toMatchObject({ kind: 'model', sameConsole: true, console: null });
  });

  it('knows a definition on the older address of the same cluster, and the key goes to that host', () => {
    const old = { ...def, model: { ...def.model, base_url: OLD_EXAMPLE_MODEL_URL } };
    expect(secretPurpose(old, 'ddc-inference', DEVNET_API)).toMatchObject({
      kind: 'model',
      host: 'inference-gateway.compute.dev.ddcdragon.com',
      sameConsole: true,
      console: null,
    });
    expect(secretPurpose(old, 'ddc-inference', 'https://api.test.dragon-2.xyz/inference')).toMatchObject({
      sameConsole: false,
      console: 'https://developer.compute.dev.ddcdragon.com',
    });
  });

  it('names the hosts a rule credential is sent to', () => {
    expect(secretPurpose(def, 'github-readonly', DEVNET_API)).toEqual({
      kind: 'rule',
      name: 'github-readonly',
      hosts: ['api.github.com'],
      source: {
        what: expect.stringContaining('GitHub fine-grained personal access token with read-only access'),
        url: 'https://github.com/settings/personal-access-tokens/new',
      },
    });
  });

  it('knows no source for a host it has no rule for', () => {
    const npm = {
      ...def,
      egress: { allow: [{ host: 'registry.npmjs.org', methods: ['GET' as const], credential: 'npm' }] },
    };
    expect(secretPurpose(npm, 'npm', DEVNET_API)).toMatchObject({ kind: 'rule', source: null });
  });

  it('lists only the secrets the bucket lacks', () => {
    const have = [
      {
        name: 'github-readonly',
        type: 'header' as const,
        header: 'Authorization',
        hosts: [],
        created_at: '',
        updated_at: '',
      },
    ];
    expect(missingSecrets(def, have)).toEqual(['ddc-inference']);
  });
});

describe('onConsoleGateway', () => {
  it('is true for a model on this console’s inference API, and only on its cluster', () => {
    expect(onConsoleGateway(EXAMPLE_MODEL_URL, DEVNET_API)).toBe(true);
    expect(onConsoleGateway(`${EXAMPLE_MODEL_URL}/`, `${DEVNET_API}/`)).toBe(true);
    expect(onConsoleGateway(EXAMPLE_MODEL_URL, 'https://api.compute.test.ddcdragon.com/inference')).toBe(false);
    expect(onConsoleGateway('not a url', DEVNET_API)).toBe(false);
    expect(onConsoleGateway(EXAMPLE_MODEL_URL, '')).toBe(false);
  });

  it('takes the older address of the same cluster’s model as this console’s too', () => {
    expect(onConsoleGateway(OLD_EXAMPLE_MODEL_URL, DEVNET_API)).toBe(true);
    expect(onConsoleGateway(OLD_EXAMPLE_MODEL_URL, 'https://api.test.dragon-2.xyz/inference')).toBe(false);
  });

  it('is not the API host’s other paths, nor another provider on a host called api.', () => {
    expect(onConsoleGateway('https://api.compute.dev.ddcdragon.com/v1', DEVNET_API)).toBe(false);
    expect(onConsoleGateway('https://api.anthropic.com', DEVNET_API)).toBe(false);
  });

  it('compares hosts for an inference API that names no cluster (a gateway on localhost)', () => {
    expect(onConsoleGateway('http://localhost:8083/anthropic', 'http://localhost:8083')).toBe(true);
    expect(onConsoleGateway('http://127.0.0.1:8083/anthropic', 'http://localhost:8083')).toBe(false);
  });
});

describe('consoleForModel', () => {
  it('is the developer console of the model’s cluster, in either form of its address', () => {
    expect(consoleForModel('https://api.test.dragon-2.xyz/inference/anthropic')).toBe(
      'https://developer.test.dragon-2.xyz',
    );
    expect(consoleForModel(OLD_EXAMPLE_MODEL_URL)).toBe('https://developer.compute.dev.ddcdragon.com');
  });

  it('is none for any other endpoint', () => {
    expect(consoleForModel('https://api.anthropic.com')).toBeNull();
    expect(consoleForModel('https://api.test.dragon-2.xyz/v1')).toBeNull();
    expect(consoleForModel('https://inference-gateway.')).toBeNull();
    expect(consoleForModel('not a url')).toBeNull();
  });
});
