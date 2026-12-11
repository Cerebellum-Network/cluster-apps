import { useState } from 'react';
import { Box, Typography } from '@cluster-apps/ui';
import { Button } from '@mui/material';

import { color, hairline, text } from '~/components/ui';

/**
 * Collapses the rows that are down into one line, "3 nodes down · Show", that
 * opens them. `rows` arrive sorted with the down ones last. A row `openKey`
 * points at (a link's `?node=`) opens the line, so the link lands on it.
 */
export function useDownRows<T>(
  rows: readonly T[],
  isDown: (t: T) => boolean,
  rowKey: (t: T) => string,
  openKey: string | null,
) {
  const [shown, setShown] = useState(false);
  const down = rows.filter(isDown);
  const wanted = openKey !== null && down.some((r) => rowKey(r) === openKey);
  const expanded = shown || wanted;
  return {
    rows: expanded ? [...rows] : rows.filter((r) => !isDown(r)),
    toggle:
      down.length > 0 ? <DownLine count={down.length} shown={expanded} onToggle={() => setShown(!expanded)} /> : null,
  };
}

export function DownLine({ count, shown, onToggle }: { count: number; shown: boolean; onToggle: () => void }) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '8px 22px',
        borderTop: hairline,
        backgroundColor: color.inset,
      }}
    >
      <Typography sx={{ ...text.secondary }}>
        {count} {count === 1 ? 'node' : 'nodes'} down ·
      </Typography>
      <Button
        size="small"
        variant="text"
        aria-expanded={shown}
        onClick={onToggle}
        sx={{ minWidth: 0, padding: '0 4px', textTransform: 'none', fontSize: 13 }}
      >
        {shown ? 'Hide' : 'Show'}
      </Button>
    </Box>
  );
}
