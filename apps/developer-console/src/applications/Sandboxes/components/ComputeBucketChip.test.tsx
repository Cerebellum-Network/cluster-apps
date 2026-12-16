import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ComputeContext, type Compute } from '~/compute/ComputeProvider';
import ComputeBucketChip from './ComputeBucketChip';

const render = (bucketId: string, buckets: string[]) =>
  renderToStaticMarkup(
    <ComputeContext.Provider value={{ bucketId, buckets, selectBucket: vi.fn() } as unknown as Compute}>
      <ComputeBucketChip />
    </ComputeContext.Provider>,
  );

describe('ComputeBucketChip', () => {
  it('is a picker of the wallet’s buckets when it owns more than one', () => {
    const html = render('4050', ['3292', '4050']);
    expect(html).toContain('aria-label="Compute bucket"');
    expect(html).toContain('4050');
  });

  it('is the plain chip with one bucket', () => {
    const html = render('3292', ['3292']);
    expect(html).not.toContain('aria-label="Compute bucket"');
    expect(html).toContain('Compute bucket 3292');
  });
});
