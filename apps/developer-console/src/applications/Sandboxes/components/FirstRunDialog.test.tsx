// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ComputeContext, type Compute } from '~/compute/ComputeProvider';
import { FirstRunDialog } from './FirstRunDialog';
import { FIRST_RUN, QUICKSTART_CLI, QUICKSTART_PYTHON } from './quickstart';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the quickstart', () => {
  it('labels its sandbox agent=quickstart in both snippets and in the example run here', async () => {
    expect(FIRST_RUN.labels).toEqual({ agent: 'quickstart' });
    expect(QUICKSTART_CLI).toContain(`--timeout ${FIRST_RUN.timeout_s} \\\n  --label agent=quickstart\n`);
    expect(QUICKSTART_PYTHON).toContain(
      `timeout=${FIRST_RUN.timeout_s},\n                         labels={"agent": "quickstart"})\n`,
    );

    // The create stays in flight: only its request matters here.
    const createSandbox = vi.fn(() => new Promise(() => {}));
    const root = createRoot(document.createElement('div'));
    await act(async () =>
      root.render(
        <MemoryRouter>
          <ComputeContext.Provider value={{ client: { createSandbox } } as unknown as Compute}>
            <FirstRunDialog open onClose={vi.fn()} />
          </ComputeContext.Provider>
        </MemoryRouter>,
      ),
    );
    expect(createSandbox).toHaveBeenCalledTimes(1);
    expect(createSandbox).toHaveBeenCalledWith(
      expect.objectContaining({ image: FIRST_RUN.image, labels: { agent: 'quickstart' } }),
    );
    act(() => root.unmount());
  });
});
