import { describe, expect, it } from 'vitest';

import { readLink } from './inviteLink';

describe('readLink', () => {
  it('takes the token out of the fragment, and leaves the rest of the address', () => {
    expect(readLink('', '#invite=tok')).toEqual({ token: 'tok', refused: false, search: '', hash: '' });
    expect(readLink('?a=1', '#b=2&invite=tok%20')).toEqual({
      token: 'tok',
      refused: false,
      search: '?a=1',
      hash: '#b=2',
    });
  });
  it('takes a token out of the query too, but refuses it: the web server has logged it', () => {
    expect(readLink('?invite=tok', '')).toEqual({ token: null, refused: true, search: '', hash: '' });
    expect(readLink('?a=1&invite=tok', '#b=2')).toEqual({ token: null, refused: true, search: '?a=1', hash: '#b=2' });
    // The fragment wins when both are there: that one was never sent.
    expect(readLink('?invite=old', '#invite=tok')).toEqual({ token: 'tok', refused: false, search: '', hash: '' });
  });
  it('leaves an address without one alone', () => {
    expect(readLink('?new=1', '#top')).toEqual({ token: null, refused: false, search: '?new=1', hash: '#top' });
    expect(readLink('?invite=', '')).toEqual({ token: null, refused: false, search: '', hash: '' });
  });
});
