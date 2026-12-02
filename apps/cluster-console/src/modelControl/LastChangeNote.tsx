import { Box, Typography } from '@cluster-apps/ui';
import { Tooltip } from '@mui/material';

import type { LastChange, LoadProgress } from '~/api/modelControl';
import { color } from '~/components/ui';

import { EngineLog } from './EngineLog';
import { lastChangeNote } from './lastChange';

/**
 * The line above Settings when the node's last change did not come up: when it
 * was, why, whether the previous settings were put back, and the engine log.
 * The node's raw error is in a tooltip. Nothing when the last change applied.
 */
export function LastChangeNote({
  change,
  log,
}: {
  change: LastChange | null | undefined;
  log: Pick<LoadProgress, 'engine_log_tail'>;
}) {
  const note = lastChangeNote(change);
  if (!change || !note) return null;
  const headline = <span style={{ cursor: change.error_detail ? 'help' : 'default' }}>{note.headline}</span>;
  return (
    <Box
      role="status"
      sx={{ padding: '10px 22px', backgroundColor: color.warningTint, borderTop: `1px solid ${color.border}` }}
    >
      <Typography sx={{ fontSize: 13, color: '#7A3A10', overflowWrap: 'anywhere' }}>
        {change.error_detail ? (
          <Tooltip
            title={<span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{change.error_detail}</span>}
            arrow
          >
            {headline}
          </Tooltip>
        ) : (
          headline
        )}
        {note.restored && ' · previous settings put back'}
      </Typography>
      <EngineLog p={log} />
    </Box>
  );
}
