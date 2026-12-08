import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { CloudConfig, CloudOffer } from '~/api/cloud';
import type { ConsoleApi } from '~/api/client';

import { AddHostForm } from './AddHostForm';

const offer = (o: Partial<CloudOffer>): CloudOffer => ({
  id: 'o',
  label: '1 × H100',
  gpu: 'H100',
  gpu_count: 1,
  vram_gb: 80,
  region: 'eu',
  price_per_hour: 2,
  available: true,
  ...o,
});

const html = (offers: CloudOffer[]) => {
  const config: CloudConfig = { enabled: true, providers: [{ id: 'p', name: 'P', offers }] };
  return renderToStaticMarkup(
    <AddHostForm api={{} as ConsoleApi} config={config} onCancel={() => {}} onStarted={() => {}} />,
  );
};

describe('AddHostForm offers', () => {
  it('greys an unavailable offer with the operator’s reason, and cannot select it', () => {
    const out = html([
      offer({ id: 'a', label: 'Gone', available: false, unavailable_reason: 'weights volume in use' }),
      offer({ id: 'b', label: 'Free' }),
    ]);
    expect(out).toContain('Weights volume in use');
    expect(out).toMatch(/<input[^>]*disabled[^>]*aria-label="Gone/);
    expect(out).not.toMatch(/<input[^>]*disabled[^>]*aria-label="Free/);
  });

  it('shows the start badge and what is on the volume, only for a machine that can be rented', () => {
    const m = { bucket: '1', name: 'gemma4', version: 'v1' };
    const out = html([
      offer({ id: 'w', label: 'Warm', weights: { volume: true, models: [m], start: 'warm' } }),
      offer({ id: 'c', label: 'Cold', weights: { volume: false, models: [], start: 'cold' } }),
      offer({ id: 'x', label: 'Out', available: false, weights: { volume: true, models: [m], start: 'warm' } }),
    ]);
    expect(out).toContain('Warm start');
    expect(out).toContain('On its weights volume: gemma4.');
    expect(out).toContain('Cold start');
    expect(out.match(/Warm start/g)).toHaveLength(1);
  });

  it('works with an older operator that sends no weights', () => {
    const out = html([offer({ label: 'Plain' })]);
    expect(out).toContain('Plain');
    expect(out).not.toMatch(/Warm start|Cold start|Start time unknown/);
  });

  it('says nothing about cost for an offer whose price the operator does not know (0)', () => {
    const out = html([offer({ label: 'Nebius shape', price_per_hour: 0, spot: true })]);
    expect(out).toContain('Nebius shape');
    expect(out).not.toContain('$0.00');
    expect(out).not.toContain('≈');
    expect(out).not.toMatch(/\/h</);
    expect(out).not.toContain('spot');
  });

  it('prices an offer with a known price, estimate included', () => {
    const out = html([offer({ price_per_hour: 2 })]);
    expect(out).toContain('$2.00');
    expect(out).toContain('≈');
  });
});
