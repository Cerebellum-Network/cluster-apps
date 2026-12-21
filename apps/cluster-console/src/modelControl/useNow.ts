import { useEffect, useState } from 'react';

/** The time now, read again every `ms` while `active`; for a "no progress for N min" line on a screen that reads the node every 30 s. */
export function useNow(active: boolean, ms = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
