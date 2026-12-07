import { useMemo } from 'react';

import { PaymentApi } from '~/api/payment';
import { config } from '~/config';
import { loadDelegation } from '~/session/delegation';
import { useSession } from '~/session/SessionProvider';

/**
 * The Payment Service client, with the manager's delegation token from
 * sign-in:
 *  - `off`: no Payment Service configured for this console;
 *  - `no-token`: no delegation token (the wallet did not give one, or it
 *    expired): signing in again asks for a new one;
 *  - `ok`: `api` is set.
 */
export function usePaymentApi(): { api: PaymentApi | null; state: 'off' | 'no-token' | 'ok' } {
  const { info } = useSession();
  const account = info?.account;
  return useMemo(() => {
    if (!config.paymentUrl) return { api: null, state: 'off' };
    const d = loadDelegation(account);
    if (!d) return { api: null, state: 'no-token' };
    return { api: new PaymentApi(config.paymentUrl, d.token), state: 'ok' };
  }, [account]);
}
