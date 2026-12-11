import { Box, Stack, Typography } from '@cluster-apps/ui';
import { TextField } from '@mui/material';

import { color, text } from '~/components/ui';

import type { EngineChoice } from './overrides';

/**
 * Which engine runs the model, for a package that carries more than one. The
 * choice is stored as `overrides.framework`; picking another engine than the one
 * that runs starts that engine's settings from the package's own, so nothing of
 * the running engine's carries over.
 */
export function EngineSelect({
  choice,
  onSelect,
  disabled,
}: {
  choice: EngineChoice;
  onSelect: (framework: string) => void;
  disabled?: boolean;
}) {
  if (!choice.show) return null;
  return (
    <Box sx={{ padding: '4px 22px 18px' }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, marginBottom: 1 }}>Engine</Typography>
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
        <TextField
          size="small"
          select
          SelectProps={{ native: true }}
          value={choice.framework ?? ''}
          disabled={disabled}
          onChange={(e) => onSelect(e.target.value)}
          inputProps={{ 'aria-label': 'Engine' }}
          sx={{ minWidth: 180 }}
        >
          {choice.available.map((e) => (
            <option key={e} value={e}>
              {e}
              {e === choice.running ? ' (running)' : ''}
            </option>
          ))}
        </TextField>
        <Typography sx={{ ...text.caption, color: choice.switching ? color.text : color.textSecondary }}>
          {choice.switching
            ? `Switching to ${choice.framework}: it starts from the package’s own ${choice.framework} settings, and the ${choice.running ?? 'running'} settings below are dropped.`
            : 'The package can run on more than one engine. Changing it reloads the model on the other.'}
        </Typography>
      </Stack>
    </Box>
  );
}
