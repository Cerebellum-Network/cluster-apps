import { describe, expect, it } from 'vitest';

import { cliModelKey, examplesSetup, pythonModelKey } from '../components/quickstart';
import { EXAMPLES_DOWNLOAD, EXAMPLES_MODEL_URL, examplesOnCluster, onClusterModel, RELEASE_EXAMPLES } from '.';

/** Dragon 2 testnet's Anthropic-compatible base URL, under its inference API. */
const D2 = 'https://api.test.dragon-2.xyz/inference/anthropic';
const research = RELEASE_EXAMPLES[0].def;

describe('the example agents', () => {
  it('are research and sre: no langgraph, which is a framework', () => {
    expect(RELEASE_EXAMPLES.map((e) => e.def.name)).toEqual(['research', 'sre']);
    expect(EXAMPLES_DOWNLOAD).toBe(
      'gh release download cli/v0.1.15 -R Cerebellum-Network/ddc-node -p research.json -p sre.json',
    );
  });

  it('call devnet’s inference API in these files, at its Anthropic base URL, both on the same one', () => {
    expect(EXAMPLES_MODEL_URL).toBe('https://api.compute.dev.ddcdragon.com/inference/anthropic');
    expect(RELEASE_EXAMPLES.map((e) => e.def.model.base_url)).toEqual([EXAMPLES_MODEL_URL, EXAMPLES_MODEL_URL]);
  });
});

describe('onClusterModel', () => {
  it('puts the model on this cluster’s inference API, the rest kept', () => {
    const d = onClusterModel(research, `${D2}/`);
    expect(d.model).toEqual({ ...research.model, base_url: D2 });
    expect({ ...d, model: research.model }).toEqual(research);
  });

  it('leaves a definition alone on devnet, without an inference API, or with a model of its own', () => {
    expect(onClusterModel(research, EXAMPLES_MODEL_URL)).toBe(research);
    expect(onClusterModel(research, '')).toBe(research);
    const own = { ...research, model: { ...research.model, base_url: 'https://api.anthropic.com' } };
    expect(onClusterModel(own, D2)).toBe(own);
  });
});

describe('examplesOnCluster', () => {
  it('sets the downloaded files’ base_url to this cluster’s inference API, naming no other address', () => {
    expect(examplesOnCluster(D2).split('\n')).toEqual([
      `perl -pi -e 's#"base_url": "[^"]*"#"base_url": "https://api.test.dragon-2.xyz/inference/anthropic"#' research.json sre.json`,
      `for f in research.json sre.json; do grep -qF '"base_url": "https://api.test.dragon-2.xyz/inference/anthropic"' "$f" || echo "$f: base_url not set, edit it by hand" >&2; done`,
    ]);
    expect(examplesSetup(D2).split('\n')).toEqual([
      "# The example definitions: assets of the CLI's release",
      EXAMPLES_DOWNLOAD,
      "# Point their model at this cluster's inference API",
      ...examplesOnCluster(D2).split('\n'),
    ]);
  });

  it('checks each file afterwards, so a rewrite that matched nothing does not pass in silence', () => {
    const check = examplesOnCluster(D2).split('\n')[1];
    for (const e of RELEASE_EXAMPLES) expect(check).toContain(` ${e.file}`);
    expect(check).toContain(`grep -qF '"base_url": "${D2}"' "$f" || echo`);
  });

  it('is there on devnet too: the release’s assets name an older address', () => {
    expect(examplesOnCluster(`${EXAMPLES_MODEL_URL}/`)).toContain(`"base_url": "${EXAMPLES_MODEL_URL}"#'`);
    expect(examplesOnCluster(`${EXAMPLES_MODEL_URL}/`)).toContain(`grep -qF '"base_url": "${EXAMPLES_MODEL_URL}"'`);
    expect(examplesOnCluster('')).toBe('');
    expect(examplesSetup('').split('\n')).toHaveLength(2);
  });

  it('rewrites the release’s base_url line as these files have it', () => {
    const line = '    "base_url": "https://old.example.com/anthropic",';
    const [, pattern, replacement] = examplesOnCluster(D2).match(/s#(.*?)#(.*?)#'/) ?? [];
    expect(line.replace(new RegExp(pattern), replacement)).toBe(`    "base_url": "${D2}",`);
  });
});

describe('the model key', () => {
  it('is sent only to the inference API’s host, from the CLI and from Python', () => {
    expect(cliModelKey(D2)).toBe('cere secret set ddc-inference --from-login --host api.test.dragon-2.xyz');
    expect(pythonModelKey(D2)).toBe(
      'cere.Secret.set_from_login("ddc-inference",\n                           hosts=["api.test.dragon-2.xyz"])',
    );
    expect(pythonModelKey('')).toBe('cere.Secret.set_from_login("ddc-inference")');
    expect(cliModelKey('')).toBe('cere secret set ddc-inference --from-login');
  });

  it('names the host without a port, as every other snippet does', () => {
    expect(cliModelKey('http://localhost:8083')).toBe('cere secret set ddc-inference --from-login --host localhost');
    expect(pythonModelKey('http://localhost:8083')).toContain('hosts=["localhost"])');
  });
});
