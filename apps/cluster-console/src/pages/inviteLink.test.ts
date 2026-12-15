import { describe, expect, it } from 'vitest';

import { readLink } from './inviteLink';

describe('readLink', () => {
  it('takes the token out of the fragment or the query, and leaves the rest of the address', () => {
    expect(readLink('', '#invite=tok')).toEqual({ token: 'tok', search: '', hash: '' });
    expect(readLink('?invite=tok', '')).toEqual({ token: 'tok', search: '', hash: '' });
    expect(readLink('?a=1&invite=tok%20', '#b=2')).toEqual({ token: 'tok', search: '?a=1', hash: '#b=2' });
  });
  it('leaves an address without one alone', () => {
    expect(readLink('?new=1', '#top')).toEqual({ token: null, search: '?new=1', hash: '#top' });
    expect(readLink('?invite=', '')).toEqual({ token: null, search: '', hash: '' });
  });
});
