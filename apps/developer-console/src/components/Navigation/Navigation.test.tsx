// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

import applications from '../../applications';
import Navigation from './Navigation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The sidebar as a page at `url` shows it. */
const sidebar = (url: string) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Navigation items={applications} />
      </MemoryRouter>,
    ),
  );
  const html = host.innerHTML;
  act(() => root.unmount());
  host.innerHTML = html;
  return host;
};

const link = (host: HTMLElement, path: string) => host.querySelector<HTMLAnchorElement>(`a[href="${path}"]`);

describe('Navigation', () => {
  it('has no Agents item: agents run in sandboxes, set up by a coding agent', () => {
    const host = sidebar('/inference');
    expect(link(host, '/agents')).toBeNull();
    for (const a of host.querySelectorAll('a')) expect(a.textContent).not.toContain('Exp');
  });

  it('starts at Home and calls the token page Access', () => {
    const host = sidebar('/inference');
    const hrefs = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs[0]).toBe('/home');
    expect(link(host, '/access-tokens')?.textContent).toBe('Access');
  });
});
