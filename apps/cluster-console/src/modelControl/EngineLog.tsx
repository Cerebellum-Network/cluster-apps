import { useState } from 'react';
import { Box, Typography } from '@cluster-apps/ui';
import { Button } from '@mui/material';

import type { LoadProgress } from '~/api/modelControl';
import { color, text } from '~/components/ui';

import { logTail } from './progress';

/** The engine's last lines behind a Show log button, while a model loads (the node sends them as it starts, not only after a failure). Nothing when there are none. */
export function EngineLog({
  p,
  label = 'Engine log, last lines',
}: {
  p: Pick<LoadProgress, 'engine_log_tail'>;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const tail = logTail(p);
  if (!tail) return null;
  return (
    <Box sx={{ marginTop: '4px' }}>
      <Button
        size="small"
        variant="text"
        color="secondary"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        sx={{ minWidth: 0, padding: '0 4px', textTransform: 'none', fontSize: 12.5 }}
      >
        {open ? 'Hide log' : 'Show log'}
      </Button>
      {open && (
        <>
          <Typography sx={{ ...text.caption, marginTop: '4px' }}>{label}</Typography>
          <Box
            component="pre"
            tabIndex={0}
            aria-label={label}
            onClick={(e) => e.stopPropagation()}
            sx={{
              margin: '4px 0 0',
              padding: '10px 12px',
              borderRadius: '10px',
              backgroundColor: color.codeBg,
              color: color.codeText,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12,
              lineHeight: '18px',
              whiteSpace: 'pre',
              maxHeight: 220,
              overflow: 'auto',
            }}
          >
            {logTail(p)}
          </Box>
        </>
      )}
    </Box>
  );
}
