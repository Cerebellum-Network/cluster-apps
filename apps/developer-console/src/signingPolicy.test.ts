import { describe, expect, it } from 'vitest';

import { SIGNING_PATTERN, SIGNING_SITES } from './signingPolicy';

// Every source file, as text (tests and this policy excluded).
const sources = import.meta.glob(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '!./signingPolicy.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const files = Object.fromEntries(Object.entries(sources).map(([path, text]) => [path.replace(/^\.\//, ''), text]));

describe('signing sites', () => {
  it('reads the sources', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
  });

  it('every file that signs is classified in signingPolicy.ts', () => {
    const signing = Object.keys(files).filter((f) => SIGNING_PATTERN.test(files[f]));
    const unclassified = signing.filter((f) => !(f in SIGNING_SITES));
    expect(unclassified, 'classify these in SIGNING_SITES: click, gated or primitive').toEqual([]);
  });

  it('every classified file still signs (no stale entries)', () => {
    const stale = Object.keys(SIGNING_SITES).filter((f) => !files[f] || !SIGNING_PATTERN.test(files[f]));
    expect(stale).toEqual([]);
  });

  it('says why for each entry', () => {
    for (const [f, site] of Object.entries(SIGNING_SITES)) expect(site.why.length, f).toBeGreaterThan(10);
  });
});
