/**
 * The invite link's token (`/provider/connect#invite=<token>`; `?invite=` too,
 * for links already sent). It is a secret: the page takes it out of the
 * address at once and keeps it for this tab until a wallet has claimed it.
 */
const KEY = 'cluster-console:invite-link';

/** The token in an address, and that address's query and fragment without it. */
export function readLink(search: string, hash: string): { token: string | null; search: string; hash: string } {
  let token: string | null = null;
  const without = (s: string, mark: string) => {
    const p = new URLSearchParams(s.replace(/^[?#]/, ''));
    if (!p.has('invite')) return s;
    token = p.get('invite')?.trim() || token;
    p.delete('invite');
    const rest = p.toString();
    return rest ? mark + rest : '';
  };
  const q = without(search, '?');
  const h = without(hash, '#');
  return { token, search: q, hash: h };
}

export const inviteLink = {
  get: () => sessionStorage.getItem(KEY),
  set: (token: string) => sessionStorage.setItem(KEY, token),
  clear: () => sessionStorage.removeItem(KEY),
};
