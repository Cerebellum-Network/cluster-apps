import { describe, expect, it } from 'vitest';

import type { AdminPlan } from '~/api/plans';

import { capacityCheck, capacityModels, changeOf, counted, dirty, draftOf, limitFor } from './plansEdit';

const base: Omit<AdminPlan, 'id' | 'name'> = {
  fee_cents: 0,
  period: 'month',
  included_cents: 0,
  limits: {},
  public: true,
  version: 1,
  for_sale: null,
  retired_at: null,
  contact: null,
  accounts: 0,
  pinned: 0,
  default: false,
  default_accounts: 0,
};
const free: AdminPlan = {
  ...base,
  id: 'free',
  name: 'Free',
  limits: { inference: { models: { '*': { maxInFlight: 8 } } }, storage_gb: 50 },
  default: true,
  accounts: 9,
  default_accounts: 3400,
};
const pro: AdminPlan = {
  ...base,
  id: 'pro',
  name: 'Pro',
  fee_cents: 5000,
  included_cents: 1000,
  limits: {
    inference: { models: { '*': { maxInFlight: 20 }, 'qwen*': { maxInFlight: 12 } } },
    storage_gb: 500,
    delivery_gb_month: 500,
  },
  for_sale: 20,
  accounts: 2,
};
const custom: AdminPlan = { ...base, id: 'custom', name: 'Custom', public: false, accounts: 2 };

describe('draft and change', () => {
  it('a column as it is changes nothing', () => {
    expect(draftOf(pro)).toEqual({
      fee: '50',
      included: '10',
      inference: '',
      perModel: '20',
      storage: '500',
      delivery: '500',
      offered: true,
      cap: '20',
      contact: '',
    });
    expect(draftOf(free).included).toBe('');
    expect(dirty(changeOf(pro, draftOf(pro)))).toBe(false);
    expect(dirty(changeOf(free, draftOf(free)))).toBe(false);
  });

  it('a term is a new version; the other model limits stay', () => {
    const c = changeOf(pro, { ...draftOf(pro), perModel: '24' });
    expect(c.lines).toEqual(['Pro: Requests per model 20 at once → 24 at once']);
    expect(c.terms?.limits.inference?.models).toEqual({ 'qwen*': { maxInFlight: 12 }, '*': { maxInFlight: 24 } });
    expect(c.settings).toBeUndefined();
    expect(c.less).toBe(false);
  });

  it("the whole account's number is its own term", () => {
    const c = changeOf(pro, { ...draftOf(pro), inference: '30' });
    expect(c.lines).toEqual(['Pro: Requests, all models no limit → 30 at once']);
    expect(c.terms?.limits.inference_max_in_flight).toBe(30);
    expect(c.less).toBe(true);
    expect(changeOf(pro, { ...draftOf(pro), inference: '0' }).errors.inference).toMatch(/At least 1/);
  });

  it('a blank field leaves the line out of the plan; less is flagged', () => {
    const c = changeOf(pro, { ...draftOf(pro), delivery: '', fee: '59' });
    expect(c.terms?.limits.delivery_gb_month).toBeUndefined();
    expect(c.terms?.fee_cents).toBe(5900);
    expect(c.less).toBe(true);
  });

  it('offer and cap are settings, not a version', () => {
    const c = changeOf(pro, { ...draftOf(pro), offered: false, cap: '' });
    expect(c.terms).toBeUndefined();
    expect(c.settings).toEqual({ public: false, for_sale: null });
    expect(c.lines).toEqual(['Pro: hidden from the Developer Console', 'Pro: sell up to 20 → no limit']);
  });

  it('a contact is a setting: set, cleared, checked', () => {
    const set = changeOf(custom, { ...draftOf(custom), contact: ' team@example.com ' });
    expect(set.terms).toBeUndefined();
    expect(set.settings).toEqual({ contact: 'team@example.com' });
    expect(set.lines).toEqual(['Custom: “Talk to us” goes to team@example.com']);

    const withMail = { ...custom, contact: 'team@example.com' };
    expect(draftOf(withMail).contact).toBe('team@example.com');
    expect(dirty(changeOf(withMail, draftOf(withMail)))).toBe(false);
    const cleared = changeOf(withMail, { ...draftOf(withMail), contact: '  ' });
    expect(cleared.settings).toEqual({ contact: null });
    expect(cleared.lines).toEqual(['Custom: no “Talk to us” in the Developer Console']);

    const bad = changeOf(custom, { ...draftOf(custom), contact: 'talk to us' });
    expect(bad.errors.contact).toMatch(/e-mail/);
    expect(dirty(bad)).toBe(false);
  });

  it('says what is wrong, on its field', () => {
    const c = changeOf(pro, { ...draftOf(pro), fee: 'lots', inference: '0', cap: '1.5' });
    expect(Object.keys(c.errors).sort()).toEqual(['cap', 'fee', 'inference']);
    expect(dirty(c)).toBe(false);
  });
});

describe('capacity', () => {
  const models = [
    { model: 'glm-5.3', capacity: 64 },
    { model: 'qwen3-32b-awq', capacity: 32 },
    { model: 'remote', capacity: null },
  ];

  it('limit on a model: its own, a pattern, then "*"; never above the whole account\'s', () => {
    expect(limitFor(pro.limits, 'qwen3-32b-awq')).toBe(12);
    expect(limitFor(pro.limits, 'glm-5.3')).toBe(20);
    expect(limitFor({}, 'glm-5.3')).toBeUndefined();
    expect(limitFor({ inference_max_in_flight: 20 }, 'glm-5.3')).toBe(20);
    expect(limitFor({ ...pro.limits, inference_max_in_flight: 10 }, 'qwen3-32b-awq')).toBe(10);
    expect(limitFor({ ...pro.limits, inference_max_in_flight: 16 }, 'glm-5.3')).toBe(16);
  });

  it('counts paying plans only: Free is best effort', () => {
    expect(counted(free)).toBe(false);
    expect(counted(pro)).toBe(true);
    expect(counted(custom)).toBe(true);
  });

  it('sums accounts × limit per model and quota against the usable disk', () => {
    // 680 TB of disk ÷ 3 copies = 226.7 TB usable.
    const c = capacityCheck([free, pro, custom], models, 680e12, 150);
    expect(c.models.map((m) => [m.name, m.sold, m.capacity])).toEqual([
      ['glm-5.3', 40, 64],
      ['qwen3-32b-awq', 24, 32],
      ['remote', 40, null],
    ]);
    expect(c.models[1].share).toBe(75);
    expect(c.models.some((m) => m.over)).toBe(false);
    expect(c.storage?.sold).toBe(1000);
    expect(Math.round(c.storage!.capacity!)).toBe(226667);
    expect(c.unlimited).toEqual(['Custom']);
  });

  it('fits: what the first full thing leaves, per plan', () => {
    // qwen: 150% of 32 = 48, 24 sold, 12 each → 2 more; glm: 96 − 40 = 56, 20 each → 2 more.
    const c = capacityCheck([pro], models, null, 150);
    expect(c.fits.pro).toEqual({ n: 2, by: 'glm-5.3' });
    const tight = capacityCheck([{ ...pro, accounts: 4 }], models, null, 150);
    // Both full at 4 accounts (glm: 16 left, 20 each; qwen: 0 left): the first one found says it.
    expect(tight.fits.pro).toEqual({ n: 0, by: 'glm-5.3' });
    const qwenFirst = capacityCheck([pro], [{ model: 'qwen3-32b-awq', capacity: 20 }, models[0]], null, 150);
    // qwen: 30 − 24 = 6 left, 12 each → 0 more; glm → 2 more.
    expect(qwenFirst.fits.pro).toEqual({ n: 0, by: 'qwen3-32b-awq' });
    expect(tight.models.find((m) => m.name === 'qwen3-32b-awq')?.over).toBe(false);
    expect(capacityCheck([{ ...pro, accounts: 5 }], models, null, 150).models[1].over).toBe(true);
  });
});

describe('capacityModels', () => {
  const nodes = [
    { model: 'glm-5.3', ceiling: 48 },
    { model: 'gemma4_31b', ceiling: null },
  ];
  it("takes the cluster's settings, keeping what the nodes report beside them", () => {
    expect(
      capacityModels(nodes, {
        overcommit_percent: 150,
        source: 'backend_config',
        models: [
          { model: 'glm-5.3', capacity: 64 },
          { model: 'qwen3-8b', capacity: 16 },
        ],
      }),
    ).toEqual([
      { model: 'gemma4_31b', capacity: null, observed: null },
      { model: 'glm-5.3', capacity: 64, observed: 48 },
      { model: 'qwen3-8b', capacity: 16, observed: null },
    ]);
  });
  it("without settings, the nodes' ceilings stand in", () => {
    expect(capacityModels(nodes, null)).toEqual([
      { model: 'glm-5.3', capacity: 48, observed: 48 },
      { model: 'gemma4_31b', capacity: null, observed: null },
    ]);
    expect(capacityModels(null, null)).toBeNull();
  });
});
