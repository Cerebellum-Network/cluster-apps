import { describe, expect, it } from 'vitest';

import type { AdminAccount } from '~/api/accounts';
import { unitPrices } from '../api/prices';
import type { CustomerBucket } from '~/api/types';
import { usd } from '../format';

import {
  buildCustomers,
  CSV_BOM,
  customersCsv,
  decodeKey,
  matches,
  nextSort,
  ownerKeys,
  pageOf,
  searchMatches,
  sortCustomers,
  spendOf,
  type CustomerFilter,
  type SortKey,
} from './customersModel';

const A = 'aa'.repeat(32);
const B = 'bb'.repeat(32);
const C = 'cc'.repeat(32);
const D = 'dd'.repeat(32);

const sbx = (id: number, account: string | null, billed: number, last = '2026-12-03T10:00:00Z'): CustomerBucket => ({
  bucket: id,
  account,
  sandboxes: { sandboxes: 1, billed_cpu_s: billed, billed_ram_gib_s: billed / 4 },
  inference: null,
  last_active: last,
});

const inf = (
  id: number,
  account: string | null,
  gpu: number,
  tokens = 1000,
  limits = { peak: 0, atLimit: 0, modelFull: 0 },
): CustomerBucket => ({
  bucket: id,
  account,
  sandboxes: null,
  inference: {
    requests: 10,
    gpu_units: gpu,
    tokens_in: tokens,
    tokens_out: tokens / 10,
    peak_in_flight: limits.peak,
    refused_at_limit: limits.atLimit,
    refused_model_full: limits.modelFull,
  },
  last_active: null,
});

const acct = (
  account: string,
  email: string | null,
  name: string | null,
  created = '2026-12-01T00:00:00Z',
): AdminAccount => ({
  account,
  status: 'active',
  email,
  name,
  plan: 'free',
  created_at: created,
});

// $1 per GPU unit, $0.01 per CPU-second, $0.002 per GiB-second.
const PRICES = unitPrices({
  cluster_id: 'c',
  read_at: '',
  cpu_usd_per_unit: '0.01',
  ram_usd_per_unit: '0.002',
  gpu_usd_per_unit: '1',
});

describe('buildCustomers', () => {
  const buckets = [
    sbx(1, A, 10, '2026-12-03T09:00:00Z'),
    inf(2, B, 0.5),
    sbx(3, `0x${A.toUpperCase()}`, 25, '2026-12-03T11:00:00Z'),
    inf(3, `0x${A.toUpperCase()}`, 2),
    sbx(4, null, 5),
    inf(6, C, 0.01),
  ];

  it('groups an account’s buckets across services and prices them as the chain charges', () => {
    const rows = buildCustomers(buckets, null, null, PRICES);
    expect(rows.map((r) => r.key)).toEqual([A, B, 'bucket:4', C]);
    const a = rows[0];
    expect(a.buckets.map((b) => b.bucket)).toEqual([1, 3, 3]);
    expect(a.sandboxes).toEqual({ sandboxes: 2, billedCpuS: 35, billedRamGibS: 8.75 });
    expect(a.inference).toEqual({
      requests: 10,
      gpuUnits: 2,
      tokensIn: 1000,
      tokensOut: 100,
      peakInFlight: 0,
      refusedAtLimit: 0,
      refusedModelFull: 0,
    });
    expect(a.lastActive).toBe('2026-12-03T11:00:00Z');
    // 2 GPU units × $1 + 35 CPU-s × $0.01 + 8.75 GiB-s × $0.002
    expect(a.spend?.inference).toBeCloseTo(2);
    expect(a.spend?.sandboxes).toBeCloseTo(0.3675);
    expect(a.spend?.total).toBeCloseTo(2.3675);
  });

  it('takes the highest bucket peak and sums the refusals, and sorts by them', () => {
    const rows = buildCustomers(
      [
        inf(1, A, 1, 10, { peak: 6, atLimit: 3, modelFull: 1 }),
        inf(2, A, 1, 10, { peak: 4, atLimit: 2, modelFull: 0 }),
        inf(3, B, 1, 10, { peak: 9, atLimit: 0, modelFull: 0 }),
        sbx(4, C, 1),
      ],
      null,
      null,
      PRICES,
    );
    const a = rows.find((r) => r.key === A)!;
    expect(a.inference).toMatchObject({ peakInFlight: 6, refusedAtLimit: 5, refusedModelFull: 1 });
    expect(sortCustomers(rows, { key: 'refused', dir: 'desc' }).map((r) => r.key)).toEqual([A, B, C]);
    expect(sortCustomers(rows, { key: 'refused', dir: 'asc' }).map((r) => r.key)).toEqual([B, A, C]);
  });

  it('leaves spend unknown without prices, and ranks by the compute units then', () => {
    const rows = buildCustomers(buckets, null, null, null);
    expect(rows.every((r) => r.spend === null)).toBe(true);
    expect(rows.map((r) => r.key)).toEqual([A, B, C, 'bucket:4']);
    expect(
      unitPrices({ cluster_id: 'c', read_at: '', cpu_usd_per_unit: '', ram_usd_per_unit: '1', gpu_usd_per_unit: '1' }),
    ).toBeNull();
  });

  it('names a customer by email, then name, then key, then bucket', () => {
    const accounts = new Map([
      [A, acct(A, 'ann@example.test', 'Ann')],
      [B, acct(B, null, 'Bob')],
    ]);
    const by = Object.fromEntries(
      buildCustomers(buckets, accounts, null, PRICES, new Set([A, B, C])).map((r) => [r.key, r]),
    );
    expect(by[A]).toMatchObject({ label: 'ann@example.test', detail: 'Ann', unregistered: false });
    expect(by[B]).toMatchObject({ label: 'Bob', detail: 'bbbbbb…bbbb', unregistered: false });
    expect(by[C]).toMatchObject({ label: 'cccccc…cccc', detail: null, unregistered: true });
    expect(by['bucket:4']).toMatchObject({ label: 'Bucket 4', account: null, unregistered: false });
  });

  it('does not call an account unregistered when the service was not asked', () => {
    expect(buildCustomers(buckets, null, null, PRICES).find((r) => r.key === C)?.unregistered).toBe(false);
  });

  it('lists the registered accounts with no use in the same table, after those in use', () => {
    const rows = buildCustomers(
      buckets,
      new Map(),
      [acct(D, 'dee@example.test', null), acct(A, 'ann@example.test', null)],
      PRICES,
    );
    expect(rows.map((r) => r.key)).toEqual([A, B, 'bucket:4', C, D]);
    const d = rows[4];
    expect(d).toMatchObject({ label: 'dee@example.test', inference: null, sandboxes: null, buckets: [] });
    expect(d.spend?.total).toBe(0);
    expect(rows[0].label).toBe('ann@example.test');
  });
});

describe('matches, sortCustomers and pageOf', () => {
  const rows = buildCustomers(
    [sbx(41, A, 100, '2026-12-03T08:00:00Z'), inf(42, B, 3, 50_000), sbx(43, B, 1, '2026-12-03T12:00:00Z')],
    new Map([[A, acct(A, 'ann@example.test', 'Ann')]]),
    [acct(C, 'carl@example.test', null, '2026-12-04T00:00:00Z'), acct(A, 'ann@example.test', 'Ann')],
    PRICES,
  );
  const f = (o: Partial<CustomerFilter>): CustomerFilter => ({ q: '', activity: 'all', service: null, ...o });
  const keys = (o: Partial<CustomerFilter>) => rows.filter((r) => matches(r, f(o))).map((r) => r.key);

  it('searches email, name, key with or without 0x, and bucket id', () => {
    expect(keys({ q: 'ANN@' })).toEqual([A]);
    expect(keys({ q: 'ann' })).toEqual([A]);
    expect(keys({ q: `0x${B.slice(0, 8)}` })).toEqual([B]);
    expect(keys({ q: '42' })).toEqual([B]);
    expect(keys({ q: 'nobody' })).toEqual([]);
  });

  it('filters by activity and by service', () => {
    expect(keys({ activity: 'idle' })).toEqual([C]);
    expect(keys({ activity: 'active' }).sort()).toEqual([A, B].sort());
    expect(keys({ service: 'inference' })).toEqual([B]);
    expect(keys({ service: 'sandboxes' }).sort()).toEqual([A, B].sort());
  });

  it('sorts by a column either way, a customer with nothing there last', () => {
    const by = (key: SortKey, dir: 'asc' | 'desc') => sortCustomers(rows, { key, dir }).map((r) => r.key);
    expect(by('spend', 'desc')).toEqual([B, A, C]);
    expect(by('spend', 'asc')).toEqual([C, A, B]);
    expect(by('tokens', 'desc')).toEqual([B, A, C]);
    expect(by('tokens', 'asc')).toEqual([B, A, C]);
    expect(by('cpu', 'desc')).toEqual([A, B, C]);
    expect(by('cpu', 'asc')).toEqual([B, A, C]);
    expect(by('recent', 'desc')).toEqual([B, A, C]);
    expect(by('customer', 'asc')).toEqual([A, B, C]);
    expect(by('customer', 'desc')).toEqual([C, B, A]);
    expect(by('plan', 'asc')).toEqual([A, C, B]);
  });

  it('turns a sorted header round, and starts another its own way', () => {
    expect(nextSort({ key: 'spend', dir: 'desc' }, 'spend')).toEqual({ key: 'spend', dir: 'asc' });
    expect(nextSort({ key: 'spend', dir: 'asc' }, 'customer')).toEqual({ key: 'customer', dir: 'asc' });
    expect(nextSort({ key: 'customer', dir: 'asc' }, 'cpu')).toEqual({ key: 'cpu', dir: 'desc' });
  });

  it('pages, and clamps a page past the last', () => {
    const xs = Array.from({ length: 53 }, (_, i) => i);
    expect(pageOf(xs, 0, 25)).toMatchObject({ page: 0, pages: 3, from: 1, to: 25, total: 53 });
    expect(pageOf(xs, 2, 25).rows).toEqual([50, 51, 52]);
    expect(pageOf(xs, 9, 25)).toMatchObject({ page: 2, from: 51, to: 53 });
    expect(pageOf([], 0, 25)).toMatchObject({ page: 0, pages: 1, from: 0, to: 0, total: 0 });
  });
});

describe('customersCsv', () => {
  it('is a row per customer in the order shown, empty where a service was not used, formulas defused', () => {
    const accounts = new Map([[A, acct(A, 'ann@example.test', '=Ann, "the" one')]]);
    const rows = buildCustomers(
      [sbx(1, A, 7200), inf(2, A, 1.5, 1000, { peak: 6, atLimit: 3, modelFull: 1 }), sbx(4, null, 3600)],
      accounts,
      null,
      PRICES,
    );
    const csv = customersCsv(rows);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(CSV_BOM.length).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].split(',')).toHaveLength(21);
    expect(lines[0].startsWith('customer,email,name,account,registered,plan,buckets,spend_usd')).toBe(true);
    // 1.5 GPU u × $1 + 7200 CPU-s × $0.01 + 1800 GiB-s × $0.002 = 77.1
    expect(lines[1]).toBe(
      `ann@example.test,ann@example.test,"'=Ann, ""the"" one",0x${A},yes,free,1 2,77.1,1.5,75.6,10,1000,100,1.5,6,3,1,1,2,0.5,2026-12-03T10:00:00Z`,
    );
    expect(lines[2]).toBe('Bucket 4,,,,,,4,37.8,0,37.8,,,,,,,,1,1,0.25,2026-12-03T10:00:00Z');
  });
});

describe('customersCsv defusing and tiny spend', () => {
  const body = (rows: ReturnType<typeof buildCustomers>) => customersCsv(rows).slice(CSV_BOM.length).split('\r\n')[1];

  it('defuses a leading tab or CR as well as = + - @', () => {
    for (const bad of ['\tcmd', '\rcmd', '=1+1', '+1', '-1', '@sum']) {
      const rows = buildCustomers([], null, [acct(D, null, bad)], PRICES);
      expect(body(rows)).toContain(bad.startsWith('\r') ? `"'${bad}"` : `'${bad}`);
    }
  });

  it('does not export a tiny spend as 0', () => {
    const p = unitPrices({
      cluster_id: 'c',
      read_at: '',
      cpu_usd_per_unit: '0',
      ram_usd_per_unit: '0',
      gpu_usd_per_unit: '0.0000001',
    });
    const rows = buildCustomers([inf(1, A, 1)], null, null, p);
    expect(body(rows).split(',')[7]).toBe('0.0000001');
  });
});

describe('unregistered', () => {
  const bs = [sbx(1, A, 1), sbx(2, C, 1)];
  const reg = (covered: string[]) =>
    Object.fromEntries(
      buildCustomers(bs, new Map([[A, acct(A, 'a@x.test', null)]]), null, PRICES, new Set(covered)).map((r) => [
        r.key,
        r.unregistered,
      ]),
    );

  it('needs an answer covering that key', () => {
    expect(reg([A, C])).toEqual({ [A]: false, [C]: true });
  });

  it('leaves an owner the answer was not asked about (a new one on a poll) unmarked', () => {
    expect(reg([A])).toEqual({ [A]: false, [C]: false });
    expect(reg([])).toEqual({ [A]: false, [C]: false });
  });

  it('is not decided by the capped list of registered accounts alone', () => {
    const rows = buildCustomers(bs, null, [acct(A, null, null)], PRICES, new Set([C]));
    expect(rows.find((r) => r.key === C)?.unregistered).toBe(false);
  });
});

describe('searchMatches', () => {
  const rows = buildCustomers(
    [sbx(12, A, 1), sbx(7, B, 1), sbx(1234, C, 1)],
    new Map([
      [A, acct(A, 'ann@example.test', 'Ann')],
      [B, acct(B, 'bob@example.test', 'Bob')],
    ]),
    null,
    PRICES,
  );
  const hits = (q: string) => rows.filter((r) => searchMatches(r, q)).map((r) => r.key);

  it('matches all digits to a bucket id exactly, never to a stretch of a key or id', () => {
    expect(hits('12')).toEqual([A]);
    expect(hits('1')).toEqual([]);
    expect(hits('1234')).toEqual([C]);
  });

  it('matches hex, with or without 0x, to the start of a key', () => {
    expect(hits('aaaa')).toEqual([A]);
    expect(hits('0xBBB')).toEqual([B]);
    expect(hits(`0x${C}`)).toEqual([C]);
    expect(hits('abab')).toEqual([]);
    expect(hits('0x')).toEqual([]);
  });

  it('keeps substrings of email, name and plan', () => {
    expect(hits('example')).toEqual([A, B]);
    expect(hits('ann')).toEqual([A]);
    expect(hits('FREE')).toEqual([A, B]);
    expect(hits('')).toEqual([A, B, C]);
  });
});

describe('decodeKey', () => {
  it('decodes, and keeps what it cannot', () => {
    expect(decodeKey('bucket%3A4')).toBe('bucket:4');
    expect(decodeKey('100%')).toBe('100%');
  });
});

describe('spendOf and usd', () => {
  it('prices only the services used', () => {
    expect(spendOf(null, null, PRICES)).toEqual({ inference: 0, sandboxes: 0, total: 0 });
    expect(spendOf(null, { sandboxes: 1, billedCpuS: 100, billedRamGibS: 0 }, null)).toBeNull();
  });

  it('shows dollars from fractions of a cent up', () => {
    expect(usd(0)).toBe('$0.00');
    expect(usd(0.001531)).toBe('$0.0015');
    expect(usd(0.0000001)).toBe('$0.0000001');
    expect(usd(12.4)).toBe('$12.40');
    expect(usd(12_345)).toBe('$12.3K');
    expect(usd(null)).toBe('—');
  });
});

describe('ownerKeys', () => {
  it('is each owner once, normalised', () => {
    expect(ownerKeys([sbx(1, A, 1), sbx(2, `0x${A}`, 1), sbx(3, null, 1), inf(4, B, 1)])).toEqual([A, B]);
  });
});
