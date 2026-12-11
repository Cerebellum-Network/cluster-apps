import { useMemo, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, InputAdornment, Table, TableBody, TableCell, TableRow, TextField } from '@mui/material';
import { KeyboardArrowDown, KeyboardArrowRight, Search } from '@mui/icons-material';

import type { EngineReport, EngineSchema, Overrides } from '~/api/modelControl';
import { color, hairline, mono, Panel, Pill, text } from '~/components/ui';

import { engineArgRows } from './engineSchema';

const MARKER = {
  set: { tone: 'primary', words: 'set by us', title: 'Set in this model’s config or settings' },
  'non-default': { tone: 'warning', words: 'not default', title: 'Differs from the engine’s default' },
} as const;

/** The engine line: its framework and version, as the node reports them. */
export const engineWords = (e: EngineReport['engine']) =>
  e ? [e.framework, e.version].filter(Boolean).join(' ') : null;

/**
 * "Engine arguments in effect": every argument the engine runs with, in a
 * compact table you can search by name; collapsed, with a count. Values we set
 * and values that differ from the engine's default carry a marker.
 */
export function EngineArgsPanel({
  report,
  overrides,
  schema,
}: {
  report: EngineReport;
  overrides: Overrides | null;
  schema: EngineSchema;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const framework = report.engine?.framework;
  const rows = useMemo(
    () =>
      engineArgRows({
        resolved: report.engine_config_resolved,
        config: report.engine_config,
        overrides,
        framework,
        schema,
      }),
    [report.engine_config_resolved, report.engine_config, overrides, framework, schema],
  );
  const shown = q.trim() === '' ? rows : rows.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const engine = engineWords(report.engine);
  if (!engine && rows.length === 0) return null;
  return (
    <Panel flush>
      <Box sx={{ padding: '12px 22px' }}>
        {engine && (
          <Typography sx={{ fontSize: 13 }}>
            <Box component="span" sx={{ color: color.textSecondary }}>
              Engine{' '}
            </Box>
            <Box component="span" sx={{ fontFamily: mono, fontWeight: 600 }}>
              {engine}
            </Box>
          </Typography>
        )}
        {rows.length > 0 && (
          <Button
            variant="text"
            color="secondary"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            startIcon={open ? <KeyboardArrowDown /> : <KeyboardArrowRight />}
            sx={{ textTransform: 'none', fontWeight: 600, marginLeft: engine ? '-8px' : 0 }}
          >
            Engine arguments in effect ({rows.length})
          </Button>
        )}
        {rows.length > 0 && !report.engine_config_resolved && (
          <Typography sx={text.caption}>
            The engine does not report its own defaults: this is what it was started with.
          </Typography>
        )}
      </Box>
      {open && rows.length > 0 && (
        <Box sx={{ borderTop: hairline }}>
          <Box sx={{ padding: '10px 22px' }}>
            <TextField
              size="small"
              fullWidth
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by argument name"
              inputProps={{ 'aria-label': 'Filter engine arguments by name' }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
            <Typography sx={{ ...text.caption, marginTop: '4px' }} role="status">
              {shown.length === rows.length ? `${rows.length} arguments` : `${shown.length} of ${rows.length}`}
            </Typography>
          </Box>
          <Box sx={{ maxHeight: 360, overflow: 'auto' }}>
            <Table size="small" aria-label="Engine arguments in effect">
              <TableBody>
                {shown.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell
                      sx={{ fontFamily: mono, fontSize: 12.5, padding: '3px 22px', whiteSpace: 'nowrap', width: '38%' }}
                    >
                      {r.name}
                    </TableCell>
                    <TableCell
                      title={r.value}
                      sx={{
                        fontFamily: mono,
                        fontSize: 12.5,
                        padding: '3px 8px',
                        maxWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.value}
                    </TableCell>
                    <TableCell sx={{ padding: '3px 22px 3px 8px', whiteSpace: 'nowrap', width: '1%' }}>
                      {r.marker && (
                        <Pill tone={MARKER[r.marker].tone} title={MARKER[r.marker].title}>
                          {MARKER[r.marker].words}
                        </Pill>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} sx={{ padding: '8px 22px' }}>
                      <Stack>
                        <Typography sx={text.secondary}>No argument is named like “{q}”.</Typography>
                      </Stack>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Box>
        </Box>
      )}
    </Panel>
  );
}
