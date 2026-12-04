/**
 * Who the customers are: the Payment Service's account list for the cluster
 * manager (ddc-node cluster/payment-service, `GET /v1/admin/accounts`, M19),
 * read with the manager's wallet delegation token. The console backend only
 * knows each bucket's owner key; the email and name are the service's, given
 * when the account registered in the Developer Console.
 */

/** One account as the Payment Service lists it. */
export interface AdminAccount {
  account: string;
  status: 'active' | 'suspended' | 'closed';
  email: string | null;
  name: string | null;
  plan: string;
  created_at: string;
}

/** An error answer from the Payment Service, in its `{error: {code, message}}` envelope. */
export class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

/** The most keys the service takes in one call. */
export const MAX_KEYS = 100;

type Fetch = typeof fetch;

/** One page of the account list, newest first; `next_cursor` is null on the last page. */
export interface AccountsPage {
  accounts: AdminAccount[];
  next_cursor: string | null;
}

async function getPage(
  baseUrl: string,
  token: string,
  q: URLSearchParams,
  signal: AbortSignal | undefined,
  fetchImpl: Fetch,
): Promise<AccountsPage> {
  const res = await fetchImpl(`${baseUrl}/v1/admin/accounts?${q}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    signal,
  });
  let body: Partial<AccountsPage> & { error?: { code?: string; message?: string } } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // Not JSON: the status says enough.
  }
  if (!res.ok) {
    throw new PaymentError(
      res.status,
      body.error?.code ?? `http_${res.status}`,
      body.error?.message ?? `HTTP ${res.status}`,
    );
  }
  return { accounts: body.accounts ?? [], next_cursor: body.next_cursor ?? null };
}

/**
 * The registered accounts among `keys` (hex), by key in lower case without
 * 0x. A key that is not registered is simply not in the map.
 */
export async function readAccounts(
  baseUrl: string,
  token: string,
  keys: string[],
  signal?: AbortSignal,
  fetchImpl: Fetch = (...args) => fetch(...args),
): Promise<Map<string, AdminAccount>> {
  const out = new Map<string, AdminAccount>();
  const unique = [...new Set(keys.map((k) => k.toLowerCase().replace(/^0x/, '')))];
  for (let i = 0; i < unique.length; i += MAX_KEYS) {
    const q = new URLSearchParams({ limit: `${MAX_KEYS}` });
    for (const k of unique.slice(i, i + MAX_KEYS)) q.append('account', k);
    const page = await getPage(baseUrl, token, q, signal, fetchImpl);
    for (const a of page.accounts) out.set(a.account.toLowerCase(), a);
  }
  return out;
}

/** One page of every registered account, newest first, from `cursor` (none: the first page). */
export function listAccounts(
  baseUrl: string,
  token: string,
  cursor: string | null,
  limit = MAX_KEYS,
  signal?: AbortSignal,
  fetchImpl: Fetch = (...args) => fetch(...args),
): Promise<AccountsPage> {
  const q = new URLSearchParams({ limit: `${limit}` });
  if (cursor) q.set('cursor', cursor);
  return getPage(baseUrl, token, q, signal, fetchImpl);
}
