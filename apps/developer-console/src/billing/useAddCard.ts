import { useCallback, useRef, useState } from 'react';

import { useAccount } from '~/hooks';
import { normalizeAccount, type CardSummary } from './api';
import { saveCardBefore } from './checkout';
import { usePaymentApi } from './useBilling';

/**
 * Add (or replace) the card: straight to Stripe Checkout in setup mode, no
 * dialog first (Modal's "Add payment method"). Nothing is charged; back on
 * `/billing?checkout=card` Billing confirms and reloads the profile.
 *
 * `start(card)` takes the card on file now (null for none), so the return can
 * tell when the new one has landed. While the session is created `starting` is
 * true (and stays true once the browser is leaving for Stripe); a failure sets
 * `error` and resolves false. A second `start` while one runs is ignored.
 */
export function useAddCard() {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const api = usePaymentApi();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const start = useCallback(
    async (card: CardSummary | null): Promise<boolean> => {
      if (busy.current || !pubkey) return false;
      busy.current = true;
      setStarting(true);
      setError(null);
      try {
        // Stripe returns to payment-service's STRIPE_CARD_SUCCESS_URL (/billing?checkout=card).
        const url = await api.saveCard(pubkey);
        saveCardBefore(card);
        window.location.assign(url);
        return true;
      } catch (e) {
        busy.current = false;
        setStarting(false);
        setError(`Couldn't open the card form. ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    },
    [api, pubkey],
  );
  const clearError = useCallback(() => setError(null), []);

  return { start, starting, error, clearError, ready: !!pubkey };
}
