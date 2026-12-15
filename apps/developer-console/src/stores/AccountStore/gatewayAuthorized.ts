/**
 * Whether this browser has seen the storage gateway authorized as a wallet's
 * on-chain proxy, per account, in localStorage. The authoritative answer is the
 * gateway's signed /auth/status, but that signature needs the wallet's keys,
 * which a page reload drops: asking it on every boot put up a passkey prompt
 * on every refresh. A remembered "yes" stands in until the wallet is warm.
 * Not a secret: it only decides whether Storage offers "Authorize".
 */
const PREFIX = 'dc.storage.gatewayAuthorized:';

export function knownGatewayAuthorized(account: string): boolean {
  try {
    return localStorage.getItem(PREFIX + account) === '1';
  } catch {
    return false;
  }
}

export function rememberGatewayAuthorized(account: string, authorized: boolean): void {
  try {
    if (authorized) localStorage.setItem(PREFIX + account, '1');
    else localStorage.removeItem(PREFIX + account);
  } catch {
    /* storage blocked: the next warm boot asks the gateway again */
  }
}
