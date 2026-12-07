import { describe, expect, it } from 'vitest';

import type { AdminPlan, CapacitySettings } from '~/api/plans';

import {
  capacityCheck,
  capacityGaps,
  capacityModels,
  changedSince,
  changeOf,
  counted,
  dirty,
  draftOf,
  limitFor,
  rebase,
  storageFigure,
  storageHow,
} from './plansEdit';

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
    { model: 'glm-5.3', ids: [], capacity: 64 },
    { model: 'qwen3-32b-awq', ids: [], capacity: 32 },
    { model: 'remote', ids: [], capacity: null },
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

  it('sums accounts × limit per model and quota against the storage capacity (user bytes)', () => {
    // 226.7 TB of storage, as /capacity serves it.
    const c = capacityCheck([free, pro, custom], models, 680e12 / 3, 150);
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

  it('a plan that caps some models and sets no whole-account number is not counted on the others', () => {
    const some: AdminPlan = {
      ...pro,
      id: 'some',
      name: 'Some',
      limits: { inference: { models: { 'qwen*': { maxInFlight: 12 } } } },
    };
    const c = capacityCheck([pro, some], models, null, 150);
    expect(c.unlimited).toEqual(['Some']);
    // It adds nothing on glm, where it has no limit, and its cap on qwen.
    expect(c.models.map((m) => m.sold)).toEqual([40, 48, 40]);
    // A whole-account number covers every model.
    expect(
      capacityCheck([{ ...some, limits: { ...some.limits, inference_max_in_flight: 30 } }], models, null, 150)
        .unlimited,
    ).toEqual([]);
  });

  it('fits: what the first full thing leaves, per plan', () => {
    // qwen: 150% of 32 = 48, 24 sold, 12 each → 2 more; glm: 96 − 40 = 56, 20 each → 2 more.
    const c = capacityCheck([pro], models, null, 150);
    expect(c.fits.pro).toEqual({ n: 2, by: 'glm-5.3' });
    const tight = capacityCheck([{ ...pro, accounts: 4 }], models, null, 150);
    // Both full at 4 accounts (glm: 16 left, 20 each; qwen: 0 left): the first one found says it.
    expect(tight.fits.pro).toEqual({ n: 0, by: 'glm-5.3' });
    const qwenFirst = capacityCheck([pro], [{ model: 'qwen3-32b-awq', ids: [], capacity: 20 }, models[0]], null, 150);
    // qwen: 30 − 24 = 6 left, 12 each → 0 more; glm → 2 more.
    expect(qwenFirst.fits.pro).toEqual({ n: 0, by: 'qwen3-32b-awq' });
    expect(tight.models.find((m) => m.name === 'qwen3-32b-awq')?.over).toBe(false);
    expect(capacityCheck([{ ...pro, accounts: 5 }], models, null, 150).models[1].over).toBe(true);
  });
});

describe('capacityModels', () => {
  const nodes = [
    { model: 'glm-5.3', bucket: '1338', version: 'v1', ceiling: 32 },
    { model: 'glm-5.3', bucket: '1338', version: 'v2', ceiling: 16 },
    { model: 'gemma4_31b', bucket: '1338', version: 'v1', ceiling: null },
  ];
  it("takes the console backend's models as they are", () => {
    const glm = {
      model: 'glm-5.3',
      ids: ['1338/glm-5.3/v1'],
      capacity: 64,
      source: 'setting' as const,
      nodes: 48,
      served: true,
    };
    expect(
      capacityModels(nodes, {
        overcommit_percent: 150,
        models: [glm],
        storage: { capacity_bytes: 1e12 / 3, source: 'nodes', disk_bytes: 1e12, redundancy: null },
        missing: [],
        read_at: '2026-12-04T10:00:00Z',
      }),
    ).toEqual([glm]);
  });
  it("without /capacity, the nodes' ceilings by name, as the backend groups them", () => {
    expect(capacityModels(nodes, null)).toEqual([
      { model: 'gemma4_31b', ids: ['1338/gemma4_31b/v1'], capacity: null, source: 'nodes', nodes: null, served: true },
      {
        model: 'glm-5.3',
        ids: ['1338/glm-5.3/v1', '1338/glm-5.3/v2'],
        capacity: 48,
        source: 'nodes',
        nodes: 48,
        served: true,
      },
    ]);
    expect(capacityModels(null, null)).toBeNull();
  });
});

describe('what /capacity could not read', () => {
  const ec = { ec_required: 16, ec_total: 48, replication_total: 20 };
  const settings = (
    missing: { source: string; detail: string }[],
    disk: number | null,
    redundancy: typeof ec | null = ec,
    capacity: number | null = disk === null ? null : disk / 3,
  ) => ({
    overcommit_percent: 150,
    models: [{ model: 'gemma4_31b', ids: [], capacity: 32, source: 'setting' as const, nodes: null, served: false }],
    storage: { capacity_bytes: capacity, source: 'nodes' as const, disk_bytes: disk, redundancy },
    missing,
    read_at: '2026-12-04T00:00:00Z',
  });
  it('the resource manager down: the nodes are missing, and served is not known', () => {
    const rm = { source: 'resource-manager GET /api/v1/nodes', detail: 'connection refused' };
    const s = settings([rm], 6e12);
    expect(capacityGaps(s)).toEqual({ models: rm, disk: null });
    expect(capacityModels(null, s)?.[0].served).toBeNull();
  });
  it('no disk figure: the storage source that did not answer, else the backend', () => {
    const vm = { source: 'metrics(ddc-nodes) storage_total_daily', detail: 'answered 503' };
    const used = { source: 'metrics(ddc-nodes) storage_used_daily', detail: 'answered 503' };
    expect(capacityGaps(settings([used, vm], null)).disk).toEqual(vm);
    expect(capacityGaps(settings([used], null)).disk).toEqual(used);
    expect(capacityGaps(settings([], null)).disk?.source).toBe('console backend');
    expect(capacityGaps(settings([], null)).models).toBeNull();
    expect(capacityModels(null, settings([], null))?.[0].served).toBe(false);
  });
  it('a disk but no capacity: the chain not read, or no erasure coding on it', () => {
    const chain = { source: 'blockchain DdcClusters.Clusters', detail: 'connection refused' };
    expect(capacityGaps(settings([chain], 6e12, null, null)).disk).toEqual(chain);
    expect(capacityGaps(settings([], 6e12, { ...ec, ec_required: 0, ec_total: 0 }, null)).disk?.detail).toMatch(
      /STORAGE_CAPACITY_BYTES/,
    );
    expect(capacityGaps(settings([chain], null, null, 5e12)).disk).toBeNull();
  });
});

describe('the storage capacity the quotas are checked against', () => {
  const ec = { ec_required: 16, ec_total: 48, replication_total: 20 };
  const caps = (storage: CapacitySettings['storage']): CapacitySettings => ({
    overcommit_percent: 150,
    models: [],
    storage,
    missing: [],
    read_at: '2026-12-04T00:00:00Z',
  });
  it("is /capacity's, in user bytes, with how it was found", () => {
    const est = storageFigure(caps({ capacity_bytes: 2e12, source: 'nodes', disk_bytes: 6e12, redundancy: ec }), null);
    expect(est).toEqual({ bytes: 2e12, source: 'nodes', disk: 6e12, redundancy: ec });
    expect(storageHow(est)).toMatch(/of disk × 16\/48 \(erasure coding on chain\)/);
    const set = storageFigure(
      caps({ capacity_bytes: 1e12, source: 'setting', disk_bytes: 6e12, redundancy: ec }),
      null,
    );
    expect(set.bytes).toBe(1e12);
    expect(storageHow(set)).toMatch(/STORAGE_CAPACITY_BYTES/);
  });
  it('without /capacity: the disk ÷ 3 copies, said so', () => {
    const f = storageFigure(null, 6e12);
    expect(f).toEqual({ bytes: 2e12, source: 'copies', disk: 6e12, redundancy: null });
    expect(storageHow(f)).toMatch(/÷ 3 copies/);
    expect(storageFigure(null, null).bytes).toBeNull();
  });
});

describe('a cap resolved as the gateway does', () => {
  const caps = (models: Record<string, number>) => ({
    inference: { models: Object.fromEntries(Object.entries(models).map(([k, n]) => [k, { maxInFlight: n }])) },
  });
  it('exact id, then exact name, then the longest pattern, "*" last', () => {
    const l = caps({ '*': 1, 'glm*': 2, 'glm-5*': 3, 'glm-5.3': 4, '1338/glm-5.3/v1': 5 });
    expect(limitFor(l, 'glm-5.3', ['1338/glm-5.3/v1'])).toBe(5);
    expect(limitFor(l, 'glm-5.3', ['1338/glm-5.3/v2'])).toBe(4);
    expect(limitFor(caps({ '*': 1, 'glm*': 2, 'glm-5*': 3 }), 'glm-5.3', [])).toBe(3);
    expect(limitFor(caps({ '*': 1, 'glm*': 2 }), 'qwen3', [])).toBe(1);
  });
  it('a pattern over ids covers a bucket; "?" is one character', () => {
    expect(limitFor(caps({ '*': 1, '1338/*': 6 }), 'glm-5.3', ['1338/glm-5.3/v1'])).toBe(6);
    expect(limitFor(caps({ '*': 1, '1338/*': 6 }), 'glm-5.3', ['7/glm-5.3/v1'])).toBe(1);
    expect(limitFor(caps({ '*': 1, 'glm-5.?': 7 }), 'glm-5.3', [])).toBe(7);
    expect(limitFor(caps({ '*': 1, 'glm-5.?': 7 }), 'glm-5.31', [])).toBe(1);
  });
  it('a model served as several ids: their caps add up, as the gateway counts per id', () => {
    const ids = ['1338/glm-5.3/v1', '1338/glm-5.3/v2'];
    expect(limitFor(caps({ '*': 1, '1338/glm-5.3/v1': 9 }), 'glm-5.3', ids)).toBe(10);
    expect(limitFor(caps({ 'glm-5.3': 6 }), 'glm-5.3', ids)).toBe(12);
    expect(limitFor(caps({ '1338/glm-5.3/v1': 3, 'glm*': 5 }), 'glm-5.3', ids)).toBe(8);
  });
  it('an id no cap matches leaves the whole account limit', () => {
    const l = { inference_max_in_flight: 20, ...caps({ '1338/glm-5.3/v2': 4 }) };
    expect(limitFor(l, 'glm-5.3', ['1338/glm-5.3/v1', '1338/glm-5.3/v2'])).toBe(20);
    expect(
      limitFor({ inference_max_in_flight: 20, ...caps({ 'glm-5.3': 15 }) }, 'glm-5.3', [
        '1338/glm-5.3/v1',
        '1338/glm-5.3/v2',
      ]),
    ).toBe(20);
  });
  it('the check passes the ids along', () => {
    const p = { ...pro, limits: caps({ '*': 1, '1338/glm-5.3/v1': 10 }), accounts: 3 };
    const c = capacityCheck([p], [{ model: 'glm-5.3', ids: ['1338/glm-5.3/v1'], capacity: 60 }], null, 150);
    expect(c.models[0].sold).toBe(30);
    expect(c.fits.pro).toEqual({ n: 6, by: 'glm-5.3' });
  });
});

describe('an edit someone else changed under', () => {
  it('a new version or other settings since the edit began', () => {
    expect(changedSince(pro, pro)).toBe(false);
    expect(changedSince(pro, { ...pro, accounts: 9 })).toBe(false);
    expect(changedSince(pro, { ...pro, version: 2 })).toBe(true);
    expect(changedSince(pro, { ...pro, public: false })).toBe(true);
    expect(changedSince(pro, { ...pro, for_sale: 10 })).toBe(true);
    expect(changedSince(pro, { ...pro, contact: 'sales@example.test' })).toBe(true);
  });

  it('keeps the manager’s fields on top of the plan as it is now', () => {
    const d = { ...draftOf(pro), fee: '60' };
    const theirs: AdminPlan = { ...pro, version: 2, included_cents: 2000, for_sale: 10 };
    expect(rebase(d, pro, theirs)).toEqual({ ...draftOf(theirs), fee: '60' });
    // Theirs is not undone: saving the rebased column changes only the fee.
    const c = changeOf(theirs, rebase(d, pro, theirs));
    expect(c.settings).toBeUndefined();
    expect(c.lines).toEqual(['Pro: Monthly fee $50.00 a month → $60.00 a month']);
  });
});
