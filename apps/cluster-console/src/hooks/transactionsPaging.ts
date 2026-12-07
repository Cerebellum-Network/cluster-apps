/** The cursors of the pages read so far for one `scope` (customer and type); the first page has none. */
export interface Paging {
  scope: string;
  cursors: (string | null)[];
}

/**
 * The cursors for `scope`: those kept while it is the same one, else just the
 * first page. Derived, not reset in an effect, so no request goes out with a
 * cursor of the customer or type before.
 */
export const cursorsFor = (p: Paging, scope: string): (string | null)[] => (p.scope === scope ? p.cursors : [null]);

/** What was read for `scope`, shown only while it is still the one asked for. */
export const readFor = <T>(r: { scope: string; value: T } | null, scope: string): T | null =>
  r && r.scope === scope ? r.value : null;

/** A deposit that failed to read is read again the next time it is wanted; one that answered is kept. */
export const retryable = (d: { error: Error } | { balance: unknown } | undefined): boolean => !d || 'error' in d;
