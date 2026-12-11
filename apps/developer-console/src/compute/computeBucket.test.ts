// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import { chooseBucket, rememberBucket, rememberedBucket } from './computeBucket';

afterEach(() => window.localStorage.clear());

describe('chooseBucket', () => {
  it('takes the picked bucket while the wallet owns it', () => {
    expect(chooseBucket(['3292', '4050'], '4050')).toBe('4050');
  });

  it('falls back to the first bucket when the pick is not one of them, or there is none', () => {
    expect(chooseBucket(['3292', '4050'], '9999')).toBe('3292');
    expect(chooseBucket(['3292', '4050'], null)).toBe('3292');
  });

  it('is null with no buckets', () => {
    expect(chooseBucket([], '4050')).toBeNull();
  });
});

describe('rememberBucket', () => {
  it('remembers the pick per account', () => {
    rememberBucket('0xaa', '4050');
    expect(rememberedBucket('0xaa')).toBe('4050');
    expect(rememberedBucket('0xbb')).toBeNull();
  });

  it('remembers nothing without an account', () => {
    rememberBucket(null, '4050');
    expect(rememberedBucket(null)).toBeNull();
  });
});
