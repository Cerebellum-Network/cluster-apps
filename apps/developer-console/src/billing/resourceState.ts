/**
 * What a resource reports while it fetches. Only the first load of an
 * account+key is "loading"; a background refetch (reload, poll) keeps the
 * previous value on screen and reports neither loading nor unsettled, so
 * nothing flickers to a skeleton.
 */
export function resourceState(fetching: boolean, hasPubkey: boolean, loadedFor: string | null, id: string) {
  const settled = hasPubkey && loadedFor === id;
  return { settled, loading: fetching && !settled };
}
