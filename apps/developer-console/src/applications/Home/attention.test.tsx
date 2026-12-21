// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Attention, type AttentionItem } from './Overview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (n: number, tone: AttentionItem['tone'] = 'bad'): AttentionItem => ({
  tone,
  title: `Sandbox ${n} stopped: out of memory`,
  detail: 'It used more memory than its limit.',
  to: `/sandboxes/list/sb-${n}`,
  action: 'Open sandbox',
});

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

const render = (items: AttentionItem[]) =>
  act(() =>
    root.render(
      <MemoryRouter>
        <Attention items={items} />
      </MemoryRouter>,
    ),
  );

describe('Attention', () => {
  it('draws nothing when nothing needs attention', () => {
    render([]);
    expect(host.innerHTML).toBe('');
  });

  it('shows three rows with their actions, then the rest on request', () => {
    render([item(1), item(2, 'warn'), item(3), item(4), item(5)]);
    const rows = () => host.querySelectorAll('a[href^="/sandboxes/list/"]');
    expect(rows()).toHaveLength(3);
    expect(host.textContent).toContain('Sandbox 1 stopped: out of memory');
    expect(rows()[0].textContent).toBe('Open sandbox');
    const more = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Show 2 more')!;
    act(() => more.click());
    expect(rows()).toHaveLength(5);
    expect(host.textContent).toContain('Show less');
  });

  it('says what to do about it to a screen reader, and on keyboard focus', () => {
    render([item(1), item(2)]);
    const link = host.querySelector('a')!;
    const described = document.getElementById(link.getAttribute('aria-describedby')!);
    expect(described?.textContent).toBe('It used more memory than its limit.');

    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    vi.useFakeTimers();
    act(() => link.focus());
    act(() => void vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('It used more memory than its limit.');
    vi.useRealTimers();
  });
});
