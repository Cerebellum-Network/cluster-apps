// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GetStarted } from './HomePage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('GetStarted', () => {
  it('offers the two guides and opens the one picked', () => {
    const onPick = vi.fn();
    act(() => root.render(<GetStarted onPick={onPick} />));
    expect(host.textContent).toContain('Inference API');
    expect(host.textContent).toContain('Deploy an agent');
    const agent = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Deploy an agent'))!;
    act(() => agent.click());
    expect(onPick).toHaveBeenCalledWith('agent');
  });
});
