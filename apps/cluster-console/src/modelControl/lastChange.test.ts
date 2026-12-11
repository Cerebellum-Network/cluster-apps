import { describe, expect, it } from 'vitest';

import { lastChangeNote } from './lastChange';

const at = '2026-12-02T10:07:00Z';

describe('lastChangeNote', () => {
  it('says nothing when the change applied or none is recorded', () => {
    expect(lastChangeNote(null)).toBeNull();
    expect(lastChangeNote(undefined)).toBeNull();
    expect(lastChangeNote({ at, result: 'applied' })).toBeNull();
  });
  it('names the error and whether the previous settings came back', () => {
    const failed = lastChangeNote({ at, result: 'failed', error: 'out of memory' });
    expect(failed?.headline).toMatch(/^Last change at \d\d:\d\d failed: out of memory$/);
    expect(failed?.restored).toBe(false);
    expect(lastChangeNote({ at, result: 'rolled_back', error: 'x' })?.restored).toBe(true);
    expect(lastChangeNote({ at, result: 'failed' })?.headline).toMatch(/failed$/);
  });
});
