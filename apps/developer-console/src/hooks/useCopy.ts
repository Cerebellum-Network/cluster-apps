import { useState } from 'react';

/** Copy text to the clipboard; `copied` is true for 1.5 s after it worked (a blocked clipboard leaves the text selectable). */
export function useCopy(): [boolean, (t: string) => void] {
  const [copied, setCopied] = useState(false);
  const copy = (t: string) => {
    navigator.clipboard
      ?.writeText(t)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        /* clipboard blocked; the text is selectable */
      });
  };
  return [copied, copy];
}
