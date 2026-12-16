import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ComputeContext, type Compute } from '~/compute/ComputeProvider';
import ComputeGate from './ComputeGate';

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
