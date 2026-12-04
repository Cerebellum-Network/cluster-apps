import { Typography } from '@cluster-apps/ui';
import { Tooltip } from '@mui/material';

import type { LoadProgress, ModelLoad } from '~/api/modelControl';
import { color } from '~/components/ui';

/** The readable reason a model failed, in the danger colour, with the raw text in a tooltip; nothing when it did not fail. */
export function ModelError({ p }: { p: Pick<LoadProgress, 'error' | 'error_detail'> }) {
  if (!p.error) return null;
  const line = (
    <Typography
      role="alert"
      sx={{
        fontSize: 12.5,
        color: color.danger,
        overflowWrap: 'anywhere',
        cursor: p.error_detail ? 'help' : 'default',
      }}
    >
      {p.error}
    </Typography>
  );
  return p.error_detail ? (
    <Tooltip title={<span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{p.error_detail}</span>} arrow>
      {line}
    </Tooltip>
  ) : (
    line
  );
}

/** A model that failed: its status says so, or the node gave a reason. */
export const failed = (m: { status?: string; load?: ModelLoad; error?: string }) =>
  m.status === 'error' || m.load?.phase === 'error' || !!m.error;
