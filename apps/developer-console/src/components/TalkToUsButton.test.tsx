import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { customBlurb, customOffers } from '~/billing/plans';
import { TalkToUsButton } from './TalkToUsButton';

describe('Custom ("Talk to us") card', () => {
  it('is offered even when /v1/plans lists no custom entry', () => {
    for (const none of [[], null, undefined]) expect(customOffers(none)).toHaveLength(1);
    const own = [{ id: 'acme', name: 'Acme', contact: 'team@example.com' }];
    expect(customOffers(own)).toEqual(own);
  });

  it('renders a disabled "Talk to us" button and no link', () => {
    const html = renderToStaticMarkup(<TalkToUsButton />);
    expect(html).toContain('Talk to us');
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('href');
    expect(html).not.toContain('mailto');
  });

  it('does not show a contact address', () => {
    expect(customBlurb('Cere')).not.toMatch(/@| at /);
  });
});
