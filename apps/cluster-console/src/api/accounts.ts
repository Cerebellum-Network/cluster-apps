/**
 * Who the customers are: the Payment Service's account list for the cluster
 * manager (ddc-node cluster/payment-service, `GET /v1/admin/accounts`, M19),
 * read with the manager's wallet delegation token. The console backend only
 * knows each bucket's owner key; the email and name are the service's, given
 * when the account registered in the Developer Console.
 */

import type { PaymentApi } from './payment';

/** One account as the Payment Service lists it. */
export interface AdminAccount {
  account: string;
  status: 'active' | 'suspended' | 'closed';
  email: string | null;
  name: string | null;
  plan: string;
  created_at: string;
}

/** The most keys the service takes in one call. */
export const MAX_KEYS = 100;

/** One page of the account list, newest first; `next_cursor` is null on the last page. */
export interface AccountsPage {
  accounts: AdminAccount[];
  next_cursor: string | null;
}

const getPage = (api: PaymentApi, q: URLSearchParams, signal: AbortSignal | undefined): Promise<AccountsPage> =>
  api.get<Partial<AccountsPage>>(`/v1/admin/accounts?${q}`, signal).then((b) => ({
    accounts: b.accounts ?? [],
    next_cursor: b.next_cursor ?? null,
  }));

/**
 * The registered accounts among `keys` (hex), by key in lower case without
 * 0x. A key that is not registered is simply not in the map.
 */
export async function readAccounts(
  api: PaymentApi,
  keys: string[],
  signal?: AbortSignal,
): Promise<Map<string, AdminAccount>> {
  const out = new Map<string, AdminAccount>();
  const unique = [...new Set(keys.map((k) => k.toLowerCase().replace(/^0x/, '')))];
  for (let i = 0; i < unique.length; i += MAX_KEYS) {
    const q = new URLSearchParams({ limit: `${MAX_KEYS}` });
    for (const k of unique.slice(i, i + MAX_KEYS)) q.append('account', k);
    const page = await getPage(api, q, signal);
    for (const a of page.accounts) out.set(a.account.toLowerCase(), a);
  }
  return out;
}

/** One page of every registered account, newest first, from `cursor` (none: the first page). */
export function listAccounts(
  api: PaymentApi,
  cursor: string | null,
  limit = MAX_KEYS,
  signal?: AbortSignal,
): Promise<AccountsPage> {
  const q = new URLSearchParams({ limit: `${limit}` });
  if (cursor) q.set('cursor', cursor);
  return getPage(api, q, signal);
}
