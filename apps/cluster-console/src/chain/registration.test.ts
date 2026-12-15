import { describe, expect, it } from 'vitest';

import { longestEra, stillGood, type For, type Signed } from './registration';

const now: For = {
  invite: 'inv_1',
  account: 'aa',
  nodeKey: 'bb',
  params: '{"StorageParams":{"host":"203.0.113.7"}}',
  nonce: 0,
  genesis: '0x01',
  spec: 73013,
};
const signed: Signed = { ...now, tx: '0x00', until: 1000 };

describe('stillGood', () => {
  it('sends what was signed for this machine, wallet and chain', () => {
    expect(stillGood(signed, now, 900)).toBe(true);
    expect(stillGood(null, now, 900)).toBe(false);
  });
  it('asks the wallet again when anything it was signed for has changed', () => {
    const changed: Partial<For>[] = [
      { invite: 'inv_2' },
      { account: 'cc' },
      { nodeKey: 'dd' },
      { params: '{"StorageParams":{"host":"203.0.113.8"}}' },
      { nonce: 1 },
      { genesis: '0x02' },
      { spec: 73014 },
    ];
    for (const c of changed) expect(stillGood(signed, { ...now, ...c }, 900), JSON.stringify(c)).toBe(false);
  });
  it('does not send it when it is about to expire', () => {
    expect(stillGood(signed, now, 990)).toBe(true);
    expect(stillGood(signed, now, 991)).toBe(false);
  });
});

describe('longestEra', () => {
  it('is a power of two the chain still remembers the block of', () => {
    expect(longestEra(2400)).toBe(2048);
    expect(longestEra(4096)).toBe(2048);
    expect(longestEra(1200)).toBe(1024);
    expect(longestEra(256)).toBe(256);
  });
});
