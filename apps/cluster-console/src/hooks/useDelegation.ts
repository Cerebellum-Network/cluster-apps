import { useMemo, useSyncExternalStore } from 'react';

import { delegationSnapshot, loadDelegation, subscribeDelegation, type Delegation } from '~/session/delegation';
import { useSession } from '~/session/SessionProvider';

/**
 * The manager's delegation token for the Payment Service, or null: none was
 * given (it arrives after sign-in), it expired, or the service refused it
 * with 401 and it was cleared. Follows those changes.
 */
export function useDelegation(): Delegation | null {
  const { info } = useSession();
  const raw = useSyncExternalStore(subscribeDelegation, delegationSnapshot);
  // `raw` only says when to look again; expiry is checked each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => loadDelegation(info?.account), [info?.account, raw]);
}
