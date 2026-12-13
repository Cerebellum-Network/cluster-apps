import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ComputeContext, type Compute } from '~/compute/ComputeProvider';
import ComputeGate from './ComputeGate';
import { ComputeBucketChip } from './ui';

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

describe('ComputeGate', () => {
  it('keeps the picker while the token for the picked bucket is refused, so another can be picked', () => {
    const compute = {
      status: 'token-error',
      bucketId: '4050',
      buckets: ['3292', '4050'],
      selectBucket: vi.fn(),
      error: { message: 'The wallet declined' },
      retry: vi.fn(),
    } as unknown as Compute;
    const html = renderToStaticMarkup(
      <ComputeContext.Provider value={compute}>
        <ComputeGate title="Sandboxes">{null}</ComputeGate>
      </ComputeContext.Provider>,
    );
    expect(html).toContain('aria-label="Compute bucket"');
    expect(html).toContain('Try again');
  });
});
