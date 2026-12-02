import { useEffect, useRef, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, IconButton, TextField, Tooltip } from '@mui/material';
import { AddCircleOutline, DeleteOutline, InfoOutlined } from '@mui/icons-material';

import type { EngineSchema } from '~/api/modelControl';
import { color, hairline, mono, Pill, text } from '~/components/ui';

import { BrowseDialog, EntryLine, NameInput } from './EntryPicker';
import { envExamples, envRowChanged, showArg, type EnvRow } from './engineSchema';

const EXAMPLES = 3;

/** What this editor is, for the info tooltip: the longer story behind the one-line explanation. */
export function envStory(prefixes: readonly string[]): string {
  return [
    'Environment variables are read by the engine process when it starts, so a change takes effect when the model reloads.',
    prefixes.length > 0
      ? `This node accepts names starting with ${prefixes.join(', ')}; any other name is refused.`
      : 'The node refuses names outside its allowed prefixes.',
    'Values are kept for this model on this node only. They are not engine arguments: those go in Advanced.',
  ].join(' ');
}

/**
 * The per-model engine environment as rows of name and value. Names suggest
 * from the schema but take any text; each row shows its own error; a row that
 * differs from what runs is tinted. Below: what is in effect now.
 */
export function EnvEditor({
  rows,
  onRows,
  nextId,
  running,
  inEffect,
  schema,
  errors,
  disabled,
}: {
  rows: EnvRow[];
  onRows: (r: EnvRow[]) => void;
  /** A row id nobody has used. */
  nextId: () => number;
  /** The env of the overrides that run now: what a row is compared with. */
  running: Record<string, string>;
  /** The env the node says the engine process has. */
  inEffect: Record<string, string> | undefined;
  schema: EngineSchema;
  errors: Record<number, string>;
  disabled?: boolean;
}) {
  const [browse, setBrowse] = useState(false);
  const prefixes = schema.allowed_prefixes;
  const known = new Map(schema.env.map((e) => [e.name, e]));
  const root = useRef<HTMLDivElement>(null);
  // The row a click on "Add variable" made or reused: its name field takes focus once it is on screen.
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    if (focusRow.current === null) return;
    root.current?.querySelector<HTMLInputElement>(`[data-env-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  }, [rows]);
  const set = (id: number, patch: Partial<EnvRow>) => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = (name = '', value = '') => {
    // A name already in a row is not added twice: that row is the place to edit it.
    if (name && rows.some((r) => r.name.trim() === name)) return;
    const blank = rows.find((r) => r.name === '' && r.value === '');
    const id = blank ? blank.id : nextId();
    if (!name) focusRow.current = id;
    onRows(blank ? rows.map((r) => (r === blank ? { ...r, name, value } : r)) : [...rows, { id, name, value }]);
  };
  const examples = envExamples(schema.env, EXAMPLES);
  const effect = Object.entries(inEffect ?? {});
  return (
    <Box ref={root} sx={{ borderTop: hairline, padding: '14px 22px 4px' }}>
      <Stack direction="row" alignItems="center" gap={0.5}>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Engine environment</Typography>
        <Tooltip title={envStory(prefixes)} arrow>
          <IconButton size="small" aria-label="About the engine environment" sx={{ padding: '2px' }}>
            <InfoOutlined sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Stack>
      <Typography sx={{ ...text.secondary, marginBottom: 1 }}>
        Environment variables the engine reads when it starts. Applied when the model reloads.
        {prefixes.length > 0 && ` Names start with ${prefixes.join(', ')}.`}
      </Typography>

      {rows.map((r) => {
        const e = known.get(r.name.trim());
        const changed = envRowChanged(r, running);
        return (
          <Box
            key={r.id}
            data-env-row={r.id}
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'minmax(0,1fr) 40px', md: 'minmax(0,1.2fr) minmax(0,1fr) 40px' },
              gap: 1,
              alignItems: 'start',
              padding: '4px 8px',
              margin: '0 -8px',
              borderRadius: '8px',
              backgroundColor: changed ? color.primaryTint + '66' : 'transparent',
            }}
          >
            <NameInput
              entries={schema.env}
              value={r.name}
              onChange={(name) => set(r.id, { name })}
              label="Variable name"
              placeholder={prefixes[0] ? `${prefixes[0]}…` : 'NAME'}
              error={errors[r.id]}
              disabled={disabled}
            />
            <TextField
              size="small"
              value={r.value}
              disabled={disabled}
              onChange={(ev) => set(r.id, { value: ev.target.value })}
              placeholder={e && showArg(e.default) !== '' ? `default ${showArg(e.default)}` : 'Value'}
              inputProps={{
                'aria-label': `Value of ${r.name || 'the variable'}`,
                spellCheck: false,
                style: { fontFamily: mono, fontSize: 12.5 },
              }}
              sx={{ gridColumn: { xs: 1, md: 'auto' } }}
            />
            <IconButton
              size="small"
              disabled={disabled}
              onClick={() => onRows(rows.filter((x) => x.id !== r.id))}
              aria-label={`Remove ${r.name || 'this row'}`}
              sx={{ gridRow: { xs: 1, md: 'auto' }, gridColumn: { xs: 2, md: 'auto' }, marginTop: '3px' }}
            >
              <DeleteOutline fontSize="small" />
            </IconButton>
            {e?.help && <Typography sx={{ ...text.caption, gridColumn: '1 / -1' }}>{e.help}</Typography>}
          </Box>
        );
      })}

      {rows.length === 0 && examples.length > 0 && (
        <Box sx={{ marginBottom: 1 }}>
          <Typography sx={text.caption}>For example, from this engine:</Typography>
          {examples.map((e) => (
            <Box
              key={e.name}
              component="button"
              type="button"
              disabled={disabled}
              onClick={() => add(e.name, showArg(e.default))}
              aria-label={`Add ${e.name}`}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                border: 0,
                background: 'transparent',
                font: 'inherit',
                cursor: 'pointer',
                padding: '4px 0',
                '&:hover, &:focus-visible': { backgroundColor: color.inset },
              }}
            >
              <EntryLine e={e} />
            </Box>
          ))}
        </Box>
      )}
      {rows.length === 0 && examples.length === 0 && (
        <Typography sx={{ ...text.caption, marginBottom: 1 }}>
          None set. Add a variable and type its name
          {prefixes.length > 0 ? `; it must start with ${prefixes.join(', ')}` : ''}.
        </Typography>
      )}

      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" sx={{ marginBottom: 1.5 }}>
        <Button
          size="small"
          variant="text"
          disabled={disabled}
          startIcon={<AddCircleOutline fontSize="small" />}
          onClick={() => add()}
          sx={{ textTransform: 'none' }}
        >
          Add variable
        </Button>
        {schema.env.length > 0 && (
          <Button
            size="small"
            variant="text"
            color="secondary"
            disabled={disabled}
            onClick={() => setBrowse(true)}
            sx={{ textTransform: 'none' }}
          >
            Browse all {schema.env.length} variables
          </Button>
        )}
      </Stack>
      <BrowseDialog
        open={browse}
        onClose={() => setBrowse(false)}
        onPick={(name) => add(name, showArg(known.get(name)?.default))}
        title={`Environment variables (${schema.env.length})`}
        entries={schema.env}
      />

      {effect.length > 0 && (
        <Box sx={{ borderTop: hairline, padding: '10px 0 12px' }}>
          <Typography sx={{ ...text.label, marginBottom: '4px' }}>In effect now</Typography>
          {effect.map(([name, value]) => (
            <Stack key={name} direction="row" gap={1} alignItems="center" sx={{ padding: '1px 0' }}>
              <Box component="span" sx={{ fontFamily: mono, fontSize: 12.5, overflowWrap: 'anywhere' }}>
                {name}={value}
              </Box>
              {name in running && (
                <Pill tone="primary" title="Set here, in this model's settings">
                  set by us
                </Pill>
              )}
            </Stack>
          ))}
        </Box>
      )}
    </Box>
  );
}
