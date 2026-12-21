import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { customBlurb } from '~/billing/plans';
import ClusterChip from './ClusterChip';

describe('ClusterChip', () => {
  const text = (html: string) =>
    html
      .replace(/<style[^>]*>.*?<\/style>/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\u00a0|&nbsp;/g, ' ');

  it('says which cluster the console is connected to', () => {
    const html = renderToStaticMarkup(<ClusterChip name="Dragon 2 (TESTNET)" />);
    expect(text(html)).toBe('Connected to Dragon 2 (TESTNET)');
    expect(html).toContain('title="Connected to Dragon 2 (TESTNET)"');
    expect(html).not.toContain('min-width:1200px');
  });

  it('compact: "Connected to" only from 1200px wide, the whole line on hover', () => {
    const html = renderToStaticMarkup(<ClusterChip name="Dragon 1" compact />);
    expect(text(html)).toBe('Connected to Dragon 1');
    expect(html).toContain('title="Connected to Dragon 1"');
    expect(html).toMatch(/@media \(min-width:1200px\)\{[^}]*display:inline/);
  });

  it('shows nothing when the deployment names no cluster', () => {
    expect(renderToStaticMarkup(<ClusterChip name="" />)).toBe('');
  });

  it('is not given a name by the build: a bare deployment shows no chip', () => {
    expect(renderToStaticMarkup(<ClusterChip />)).toBe('');
  });
});

describe('customBlurb', () => {
  it('names the cluster, or none', () => {
    expect(customBlurb('Dragon 1')).toMatch(/agreed with the team that runs Dragon 1\.$/);
    expect(customBlurb('')).toMatch(/agreed with the team that runs this cluster\.$/);
  });
});
