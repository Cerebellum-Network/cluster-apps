import type { LastChange } from '~/api/modelControl';

/** The hour and minute of a change in the viewer's zone, `14:07`. */
export function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export interface LastChangeNote {
  /** `Last change at 14:07 failed: <error>`. */
  headline: string;
  /** Said after the headline when the node put the previous settings back. */
  restored: boolean;
}

/** What Settings says about the node's last change; null unless it failed (an applied change is just what runs now). */
export function lastChangeNote(c: LastChange | null | undefined): LastChangeNote | null {
  if (!c || (c.result !== 'failed' && c.result !== 'rolled_back')) return null;
  const why = c.error?.trim();
  return {
    headline: `Last change at ${clock(c.at)} failed${why ? `: ${why}` : ''}`,
    restored: c.result === 'rolled_back',
  };
}
