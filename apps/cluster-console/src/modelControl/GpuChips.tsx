import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ButtonBase, Tooltip } from '@mui/material';
import { Check } from '@mui/icons-material';

import type { NodeGpu } from '~/api/modelControl';
import { bytes } from '~/format';
import { color, text } from '~/components/ui';

import { formatDevices } from './overrides';

/** How a GPU can be chosen: free, held by the instance being edited, or held by another model. */
export function gpuState(g: NodeGpu): 'free' | 'this' | 'other' {
  return g.held_by === null ? 'free' : g.held_by === 'this' ? 'this' : 'other';
}

/**
 * The GPUs of one node as toggles. A GPU held by another model is disabled and
 * says who holds it; "other hosts" are not offered at all. Tensor parallel is
 * the number selected.
 */
export function GpuChips({
  gpus,
  selected,
  onChange,
  disabled,
  label,
  current,
}: {
  gpus: NodeGpu[];
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  label: string;
  /** The GPUs the instance holds now, to say what an edit changes. */
  current?: string[] | null;
}) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <Box>
      <Stack direction="row" flexWrap="wrap" gap={1} role="group" aria-label={label}>
        {gpus.map((g) => {
          const state = gpuState(g);
          const on = selected.includes(g.device_id);
          const blocked = state === 'other';
          const off = disabled || blocked;
          const detail = `${g.model} · ${bytes(g.vram_used_bytes)} of ${bytes(g.vram_total_bytes)} used`;
          const chip = (
            <ButtonBase
              disabled={off}
              aria-pressed={on}
              onClick={() => toggle(g.device_id)}
              sx={{
                height: 34,
                padding: '0 12px',
                gap: '6px',
                borderRadius: '8px',
                fontSize: 13,
                fontWeight: 600,
                border: `1px solid ${on ? color.primary : color.border}`,
                backgroundColor: on ? color.primaryTint : blocked ? color.inset : color.surface,
                color: on ? color.primaryDark : blocked ? color.textTertiary : color.text,
                borderStyle: blocked ? 'dashed' : 'solid',
                '&:focus-visible': { outline: `2px solid ${color.primary}`, outlineOffset: 2 },
                '&.Mui-disabled': { pointerEvents: 'auto', cursor: 'not-allowed' },
              }}
            >
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 14,
                  height: 14,
                  borderRadius: '4px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: `1px solid ${on ? color.primary : color.border}`,
                  backgroundColor: on ? color.primary : 'transparent',
                  color: '#fff',
                }}
              >
                {on && <Check sx={{ fontSize: 12 }} />}
              </Box>
              GPU {g.device_id}
            </ButtonBase>
          );
          return (
            <Tooltip
              key={g.device_id}
              title={blocked ? `Held by ${g.held_by}. Unload it first to use this GPU.` : detail}
            >
              <span>{chip}</span>
            </Tooltip>
          );
        })}
      </Stack>
      <Typography sx={{ ...text.secondary, marginTop: '10px' }}>
        <b>Tensor parallel {selected.length}</b> = GPUs selected, on this node only.
        {current && selected.length > 0 && !sameSet(current, selected) && (
          <>
            {' '}
            <Box component="span" sx={{ color: color.primaryDark, fontWeight: 600 }}>
              Edited.
            </Box>{' '}
            Running now: GPU {formatDevices(current)}, tensor parallel {current.length}.
          </>
        )}
        {selected.length === 0 && (
          <Box component="span" sx={{ color: color.danger }}>
            {' '}
            Pick at least one GPU.
          </Box>
        )}
      </Typography>
    </Box>
  );
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x));
}
