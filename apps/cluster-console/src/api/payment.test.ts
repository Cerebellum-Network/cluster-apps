import { describe, expect, it, vi } from 'vitest';

import { PaymentApi, PaymentError } from './payment';
import { plansApi } from './plans';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('PaymentApi', () => {
  it('sends the delegation token, JSON and the extra headers to the service', async () => {
    const f = vi.fn().mockResolvedValue(ok({ version: 2 }));
    const calls = plansApi(new PaymentApi('https://payments.test', 'tok', f));
    await calls.publish(
      'pro plan',
      { fee_cents: 5000, period: 'month', included_cents: 2000, limits: {} },
      'all',
      'k1',
    );
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://payments.test/v1/admin/plans/pro%20plan/versions');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'k1',
    });
    expect(JSON.parse(init.body as string)).toMatchObject({ apply_to: 'all', terms: { fee_cents: 5000 } });
  });

  it('a read has no body and no Content-Type', async () => {
    const f = vi.fn().mockResolvedValue(ok({ plans: [] }));
    expect(await plansApi(new PaymentApi('https://p', 't', f)).list()).toEqual({ plans: [] });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://p/v1/admin/plans');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it('an error answer is a PaymentError with the service code, or the status without a body', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'forbidden', message: 'not the manager' } }), { status: 403 }),
      )
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }));
    const api = new PaymentApi('https://p', 't', f);
    const first = await api.patch('/v1/admin/plans/pro', { name: 'Pro' }).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(PaymentError);
    expect(first).toMatchObject({ status: 403, code: 'forbidden', message: 'not the manager' });
    await expect(api.get('/v1/admin/plans')).rejects.toMatchObject({ status: 502, code: 'http_502' });
  });
});
