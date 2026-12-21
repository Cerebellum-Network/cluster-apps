/**
 * When the console registers the account in payment-service: only once a load
 * of THIS account's profile has finished cleanly and found it unregistered.
 * Before its first load a profile reads `data: null, loading: false` too, so
 * "null" alone is not "not registered" — registering then would re-record the
 * terms on every visit.
 */
export function shouldRegister(
  profile: { settled: boolean; error: string | null; data: unknown },
  account: string | null,
  termsVersion: string | undefined,
  alreadyFor: string | null,
): boolean {
  return (
    !!account && !!termsVersion && profile.settled && !profile.error && profile.data === null && alreadyFor !== account
  );
}

/** What a refused registration says to the user, or null when the failure needs no message. */
export function registrationRefusal(e: unknown, signupsClosed: string): string | null {
  const code = typeof e === 'object' && e && 'code' in e ? (e as { code: unknown }).code : null;
  // The cluster takes no new accounts (its default plan is at its cap).
  if (code === 'sold_out') return signupsClosed;
  // The service wants a browser check that did not complete (blocked, timed out, or rejected).
  if (code === 'turnstile_required' || code === 'turnstile_failed') return BROWSER_CHECK_FAILED;
  return null;
}

export const BROWSER_CHECK_FAILED =
  'We couldn’t verify this browser, so billing can’t be set up yet. Turn off any content blocker for this page and reload.';
