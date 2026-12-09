import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { CloudVolume } from '~/api/cloud';

import { VolumesTable } from './VolumesPanel';

const volume = (o: Partial<CloudVolume> = {}): CloudVolume => ({
  id: 'v1',
  provider: 'p',
  name: 'weights-1',
  region: 'eu',
  size_gb: 500,
  models: [],
  configured: false,
  actions: ['grow', 'delete'],
  ...o,
});

const html = (v: CloudVolume) =>
  renderToStaticMarkup(
    <VolumesTable
      volumes={[v]}
      providers={[{ id: 'p', name: 'Cloud P', supported: true }]}
      onGrow={() => {}}
      onDelete={() => {}}
    />,
  );

describe('VolumesTable', () => {
  it('shows only the facts the operator sent', () => {
    const bare = html(volume());
    expect(bare).toContain('500 GB');
    expect(bare).toContain('Not attached');
    expect(bare).toContain('None known');
    expect(bare).not.toContain('/mo');
    const full = html(
      volume({
        used_gb: 120,
        price_per_month: 40,
        attached_host: { id: 'h1', label: 'H100 host' },
        models: [{ bucket: '1', name: 'gemma4', version: 'v1' }],
      }),
    );
    expect(full).toContain('120 GB of 500 GB used');
    expect(full).toContain('$40.00/mo');
    expect(full).toContain('H100 host');
    expect(full).toContain('gemma4');
  });

  it('offers Grow and Delete only as the volume lists them', () => {
    expect(html(volume())).toContain('Delete');
    const attached = html(volume({ actions: ['grow'] }));
    expect(attached).toContain('Grow');
    expect(attached).not.toContain('Delete');
    const none = html(volume({ actions: undefined }));
    expect(none).not.toContain('Grow');
    expect(none).not.toContain('Delete');
  });
});

describe('VolumesTable details', () => {
  it('shows no dangling separator without a region, and marks configured volumes', () => {
    const out = html(volume({ region: '', configured: true, actions: ['grow'] }));
    expect(out).toContain('Cloud P<');
    expect(out).not.toContain('·');
    expect(out).toContain('Used by offers');
    expect(html(volume())).not.toContain('Used by offers');
  });
});
