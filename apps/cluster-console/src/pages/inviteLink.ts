/**
 * The invite link's token (`/provider/connect#invite=<token>`). It is a secret:
 * the page takes it out of the address at once and keeps it for this tab until
 * a wallet has claimed it. Only the fragment is read, which the browser never
 * sends: a `?invite=` token has already reached the web server's logs, so the
 * page takes it out of the address too but does not use it (`refused`).
 */
const KEY = 'cluster-console:invite-link';

/** The token in an address's fragment, and that address's query and fragment without any invite. */
export function readLink(
  search: string,
  hash: string,
): { token: string | null; refused: boolean; search: string; hash: string } {
  const without = (s: string, mark: string) => {
    const p = new URLSearchParams(s.replace(/^[?#]/, ''));
    if (!p.has('invite')) return { value: null, rest: s };
    const value = p.get('invite')?.trim() || null;
    p.delete('invite');
    const rest = p.toString();
    return { value, rest: rest ? mark + rest : '' };
  };
  const q = without(search, '?');
  const h = without(hash, '#');
  return { token: h.value, refused: !!q.value && !h.value, search: q.rest, hash: h.rest };
}

export const inviteLink = {
  get: () => sessionStorage.getItem(KEY),
  set: (token: string) => sessionStorage.setItem(KEY, token),
  clear: () => sessionStorage.removeItem(KEY),
};
