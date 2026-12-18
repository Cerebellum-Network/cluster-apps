import { describe, expect, it } from 'vitest';

import { examplesSetup } from '../components/quickstart';
import { EXAMPLES_DOWNLOAD, examplesOnGateway, onModelGateway, RELEASE_EXAMPLES, RELEASE_MODEL_GATEWAY } from '.';

const D2 = 'https://inference-gateway.test.dragon-2.xyz';
const research = RELEASE_EXAMPLES[0].def;

describe('the example agents', () => {
  it('are research and sre: no langgraph, which is a framework', () => {
    expect(RELEASE_EXAMPLES.map((e) => e.def.name)).toEqual(['research', 'sre']);
    expect(EXAMPLES_DOWNLOAD).toBe(
      'gh release download cli/v0.1.15 -R Cerebellum-Network/ddc-node -p research.json -p sre.json',
    );
  });

  it('call devnet’s models in the release', () => {
    expect(RELEASE_MODEL_GATEWAY).toBe('https://inference-gateway.compute.dev.ddcdragon.com');
  });
});

describe('onModelGateway', () => {
  it('puts the model on this cluster’s inference gateway, the path and the rest kept', () => {
    const d = onModelGateway(research, `${D2}/`);
    expect(d.model).toEqual({ ...research.model, base_url: `${D2}/anthropic` });
    expect({ ...d, model: research.model }).toEqual(research);
  });

  it('leaves a definition alone without a gateway, or with a model of its own', () => {
    expect(onModelGateway(research, '')).toBe(research);
    const own = { ...research, model: { ...research.model, base_url: 'https://api.anthropic.com' } };
    expect(onModelGateway(own, D2)).toBe(own);
  });
});

describe('examplesOnGateway', () => {
  it('rewrites the downloaded files for another cluster', () => {
    expect(examplesOnGateway(D2)).toBe(
      "perl -pi -e 's#https://inference-gateway\\.compute\\.dev\\.ddcdragon\\.com#https://inference-gateway.test.dragon-2.xyz#' research.json sre.json",
    );
    expect(examplesSetup(D2).split('\n')).toEqual([
      "# The example definitions: assets of the CLI's release",
      EXAMPLES_DOWNLOAD,
      "# They call devnet's models: point them at this cluster's",
      examplesOnGateway(D2),
    ]);
  });

  it('is nothing on devnet, whose models they already call', () => {
    expect(examplesOnGateway(`${RELEASE_MODEL_GATEWAY}/`)).toBe('');
    expect(examplesOnGateway('')).toBe('');
    expect(examplesSetup(RELEASE_MODEL_GATEWAY).split('\n')).toHaveLength(2);
  });
});
