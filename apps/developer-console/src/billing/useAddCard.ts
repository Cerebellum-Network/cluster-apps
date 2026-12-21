import { useCallback, useRef, useState } from 'react';

import { useAccount } from '~/hooks';
import { normalizeAccount, type Account, type CardSummary } from './api';
import { saveCardBefore } from './checkout';
import { usePaymentApi, useProfile } from './useBilling';

/** Why a card cannot be added now, or null. The service refuses a suspended account's new card. */
export function addCardBlocked(profile: Account | null): string | null {
  if (profile?.status === 'suspended')
    return 'This account is suspended, so a card cannot be added. Contact support to have it reviewed.';
  return null;
}

/** What saving a card does besides saving it, or null: an overdue plan fee is charged to it at once. */
export function addCardNotice(profile: Account | null): string | null {
  if (profile?.plan_status === 'past_due') return 'The overdue plan fee is charged to this card once it is saved.';
  return null;
}

/**
 * Add (or replace) the card: straight to Stripe Checkout in setup mode, no
 * dialog first (Modal's "Add payment method"). Nothing is charged, unless a
 * plan fee is overdue; back on `/billing?checkout=card` Billing confirms and
 * reloads the profile.
 *
 * `start(card)` takes the card on file now (null for none), so the return can
 * tell when the new one has landed. While the session is created `starting` is
 * true (and stays true once the browser is leaving for Stripe); a failure sets
 * `error` and resolves false. A second `start` while one runs is ignored.
 *
 * Every caller goes through the same two checks, so no button can skip them:
 * a suspended account (`blocked`) does not start, and while `notice` is set
 * (an overdue fee the new card pays) `start` goes only with
 * `{ noticeShown: true }`, from a button that shows the notice beside it. A
 * deep link that starts by itself therefore stops at the page instead.
 */
export function useAddCard() {
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const api = usePaymentApi();
  const profile = useProfile();
  const blocked = addCardBlocked(profile.data ?? null);
  const notice = addCardNotice(profile.data ?? null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const start = useCallback(
    async (card: CardSummary | null, opts: { noticeShown?: boolean } = {}): Promise<boolean> => {
      if (busy.current || !pubkey) return false;
      if (blocked) {
        setError(blocked);
        return false;
      }
      if (notice && !opts.noticeShown) return false;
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
    [api, pubkey, blocked, notice],
  );
  const clearError = useCallback(() => setError(null), []);

  return { start, starting, error, clearError, blocked, notice, ready: !!pubkey };
}
