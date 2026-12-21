import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { NoMachines } from './NoMachines';

describe('NoMachines', () => {
  const key = 'ab'.repeat(32);
  const html = renderToStaticMarkup(<NoMachines account={key} />);

  it('says no machines yet and shows the full key with Copy key', () => {
    expect(html).toContain('No machines yet');
    expect(html).toContain(key);
    expect(html).toContain('Copy key');
  });

  it('tells the person where to send the key', () => {
    expect(html).toContain('To run machines for a provider team, send it to the team&#x27;s owner.');
  });
});
