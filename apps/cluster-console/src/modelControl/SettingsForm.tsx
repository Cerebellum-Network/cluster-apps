import { useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, TextField } from '@mui/material';
import { KeyboardArrowDown, KeyboardArrowRight } from '@mui/icons-material';

import { color, hairline, mono, text } from '~/components/ui';

import { FIELDS, type FieldDef, type FieldValues } from './overrides';

const ENUM_LABEL: Record<string, string> = { true: 'On', false: 'Off' };

function optionsOf(def: FieldDef): string[] {
  return def.kind === 'bool' ? ['true', 'false'] : (def.options ?? []);
}

/** What a field value reads as in the "Running now" column. */
export function readable(def: FieldDef, value: string, fallback?: string): string {
  if (value === '') return fallback ?? 'Default';
  const v = def.kind === 'bool' ? (ENUM_LABEL[value] ?? value) : value;
  return def.unit ? `${v} ${def.unit}` : v;
}

const DEFAULT_CHOICE = '__default';

function FieldInput({
  def,
  value,
  onChange,
  disabled,
  error,
  touched,
  keeps,
}: {
  def: FieldDef;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  error?: string;
  /** The field was edited: an empty value is then the default, not "no change". */
  touched?: boolean;
  /** Untouched, the field keeps a running value that is not the default. */
  keeps?: boolean;
}) {
  const placeholder = keeps ? 'Unchanged' : 'Default';
  const common = {
    size: 'small' as const,
    value: touched && def.kind !== 'int' && def.kind !== 'float' && value === '' && keeps ? DEFAULT_CHOICE : value,
    disabled,
    error: !!error,
    helperText: error || undefined,
    fullWidth: true,
    inputProps: { 'aria-label': def.label },
  };
  if (def.kind === 'enum' || def.kind === 'bool') {
    return (
      <TextField
        {...common}
        select
        SelectProps={{ native: true }}
        onChange={(e) => onChange(e.target.value === DEFAULT_CHOICE ? '' : e.target.value)}
      >
        <option value="" hidden={!!touched && !!keeps}>
          {placeholder}
        </option>
        {keeps && <option value={DEFAULT_CHOICE}>Default</option>}
        {optionsOf(def).map((o) => (
          <option key={o} value={o}>
            {ENUM_LABEL[o] ?? o}
          </option>
        ))}
      </TextField>
    );
  }
  return (
    <TextField
      {...common}
      placeholder={placeholder}
      inputMode={def.kind === 'int' ? 'numeric' : 'decimal'}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function Row({
  def,
  value,
  running,
  edited,
  onChange,
  onReset,
  disabled,
  error,
  showRunning,
}: {
  def: FieldDef;
  value: string;
  /** The running value, or undefined when it is not known. */
  running: string | undefined;
  /** The field was edited: it has a value of its own, shown; an untouched one shows empty and keeps what runs. */
  edited: boolean;
  onChange: (v: string) => void;
  onReset: () => void;
  disabled?: boolean;
  error?: string;
  showRunning: boolean;
}) {
  const keeps = showRunning && running !== undefined && running !== '';
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'minmax(0,1fr)',
          md: showRunning ? 'minmax(0,1.3fr) minmax(0,0.8fr) minmax(0,1fr)' : 'minmax(0,1.3fr) minmax(0,1fr)',
        },
        gap: { xs: 1, md: 2 },
        alignItems: 'start',
        padding: '12px 22px',
        borderTop: hairline,
        backgroundColor: edited ? color.primaryTint + '66' : 'transparent',
      }}
    >
      <Box minWidth={0}>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{def.label}</Typography>
        <Typography sx={{ ...text.caption }}>
          <Box component="span" sx={{ fontFamily: mono }}>
            {def.key}
          </Box>
          {def.hint ? ` · ${def.hint}` : ''}
        </Typography>
      </Box>
      {showRunning && (
        <Typography sx={{ fontSize: 13, lineHeight: '40px', color: color.textSecondary }}>
          {running === undefined ? 'Not reported' : readable(def, running)}
        </Typography>
      )}
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Box flex={1} minWidth={0}>
          <FieldInput
            def={def}
            value={value}
            onChange={onChange}
            disabled={disabled}
            error={error}
            touched={edited}
            keeps={keeps}
          />
        </Box>
        {showRunning && edited && (
          <Button size="small" variant="text" onClick={onReset} disabled={disabled} sx={{ minWidth: 0, height: 40 }}>
            Reset
          </Button>
        )}
      </Stack>
    </Box>
  );
}

/**
 * The settings fields and the Advanced JSON. Capacity-type fields show for
 * every runtime; the engine fields (vLLM arguments) show only when the model is
 * known to be vLLM, else they sit under Advanced with a note.
 */
export function SettingsForm({
  values,
  onValues,
  running,
  vllm,
  errors,
  advanced,
  onAdvanced,
  advancedError,
  runningAdvanced,
  disabled,
  showRunning = true,
  runningText,
}: {
  /** The fields that were edited, by id; the others are not in it. (The load dialog has no running value: it keeps every field.) */
  values: FieldValues;
  onValues: (v: FieldValues) => void;
  /** The field texts of what runs now; null when the node does not report them. */
  running: FieldValues | null;
  vllm: boolean;
  errors: Record<string, string>;
  advanced: string;
  onAdvanced: (t: string) => void;
  advancedError?: string;
  /** The running Advanced remainder, as JSON. */
  runningAdvanced?: string;
  disabled?: boolean;
  showRunning?: boolean;
  /** Overrides the running text of a field (the reported max_model_len when none is set). */
  runningText?: (def: FieldDef) => string | undefined;
}) {
  const [open, setOpen] = useState(!!advanced.trim() || !vllm);
  const rowFor = (def: FieldDef) => {
    const r = running ? (runningText?.(def) ?? running[def.id]) : undefined;
    return (
      <Row
        key={def.id}
        def={def}
        value={values[def.id] ?? ''}
        running={r === undefined ? undefined : r}
        edited={def.id in values}
        onChange={(v) => onValues({ ...values, [def.id]: v })}
        onReset={() => onValues(Object.fromEntries(Object.entries(values).filter(([id]) => id !== def.id)))}
        disabled={disabled}
        error={errors[def.id]}
        showRunning={showRunning}
      />
    );
  };
  const generic = FIELDS.filter((f) => f.scope === 'generic');
  const engine = FIELDS.filter((f) => f.scope === 'vllm');
  const head = (a: string) => (
    <Box
      sx={{
        display: { xs: 'none', md: 'grid' },
        gridTemplateColumns: showRunning
          ? 'minmax(0,1.3fr) minmax(0,0.8fr) minmax(0,1fr)'
          : 'minmax(0,1.3fr) minmax(0,1fr)',
        gap: 2,
        padding: '8px 22px',
        backgroundColor: color.inset,
        borderTop: hairline,
        ...text.label,
      }}
    >
      <span>{a}</span>
      {showRunning && <span>Running now</span>}
      <span>New value</span>
    </Box>
  );
  return (
    <Box>
      {head('Capacity')}
      {generic.map(rowFor)}
      {vllm && (
        <>
          {head('Engine setting (vLLM)')}
          {engine.map(rowFor)}
        </>
      )}
      <Box sx={{ borderTop: hairline }}>
        <Button
          variant="text"
          color="secondary"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          startIcon={open ? <KeyboardArrowDown /> : <KeyboardArrowRight />}
          sx={{ margin: '6px 12px', textTransform: 'none', fontWeight: 600 }}
        >
          Advanced{vllm ? ': any engine argument' : ''}
        </Button>
        {open && (
          <Box sx={{ padding: '0 0 16px' }}>
            {!vllm && (
              <Box sx={{ padding: '0 22px 8px' }}>
                <Typography sx={{ ...text.secondary }}>
                  The console can’t tell this model’s engine. These are vLLM arguments: a runtime that is not vLLM
                  ignores them.
                </Typography>
              </Box>
            )}
            {!vllm && engine.map(rowFor)}
            <Box sx={{ padding: '10px 22px 0' }}>
              <Typography sx={{ ...text.secondary, marginBottom: '6px' }}>
                JSON, merged with the settings above. Engine arguments go in{' '}
                <Box component="span" sx={{ fontFamily: mono }}>
                  inference.vllm
                </Box>
                .{showRunning && runningAdvanced !== undefined && ' Running now: '}
                {showRunning && runningAdvanced !== undefined && (
                  <Box component="span" sx={{ fontFamily: mono }}>
                    {runningAdvanced.replace(/\s+/g, ' ')}
                  </Box>
                )}
              </Typography>
              <TextField
                multiline
                minRows={4}
                fullWidth
                value={advanced}
                disabled={disabled}
                onChange={(e) => onAdvanced(e.target.value)}
                error={!!advancedError}
                helperText={advancedError || ' '}
                placeholder={'{\n  "inference": { "vllm": { "enable_chunked_prefill": true } }\n}'}
                inputProps={{
                  'aria-label': 'Advanced settings as JSON',
                  spellCheck: false,
                  style: { fontFamily: mono, fontSize: 12.5 },
                }}
              />
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}
