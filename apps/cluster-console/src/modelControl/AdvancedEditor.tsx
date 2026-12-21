import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, IconButton, MenuItem, Switch, TextField, Tooltip } from '@mui/material';
import { InfoOutlined } from '@mui/icons-material';

import type { EngineSchema } from '~/api/modelControl';
import { color, hairline, mono, text } from '~/components/ui';

import { BrowseDialog, EntryLine, NameInput } from './EntryPicker';
import {
  argKind,
  findArg,
  insertKey,
  keyAtCursor,
  parseArgInput,
  searchEntries,
  showArg,
  withArg,
  type ArgIssue,
} from './engineSchema';

const SUGGESTIONS = 6;
const EXAMPLES = 3;

/** What the Advanced editor is, for the info tooltip. */
export const advancedStory = (framework: string | undefined) =>
  [
    'Engine arguments are the options the engine itself takes, such as its memory or batching limits.',
    framework
      ? `They go in inference.${framework} as JSON, merged with the settings above, and are applied when the model reloads.`
      : 'They go in inference.vllm as JSON (the engine is not known yet, and vllm is the only block accepted then), merged with the settings above, and are applied when the model reloads.',
    'Type a name between quotes to see suggestions with their description and default. Unknown names and wrong value types are caught before you apply.',
  ].join(' ');

/** The help of the argument under the cursor: type, default, choices, description. */
function ArgHelp({ schema, name }: { schema: EngineSchema; name: string }) {
  const arg = findArg(schema, name);
  if (!arg) return null;
  const choices = (arg.choices ?? []).map(String);
  return (
    <Box sx={{ marginTop: '6px', padding: '8px 10px', borderRadius: '8px', backgroundColor: color.inset }} role="note">
      <EntryLine e={arg} />
      {choices.length > 0 && <Typography sx={text.caption}>One of {choices.join(', ')}</Typography>}
    </Box>
  );
}

/** One argument added without typing JSON: its name from the schema, a value input fitted to its type. */
function AddArgument({
  schema,
  framework,
  advanced,
  onAdvanced,
  disabled,
}: {
  schema: EngineSchema;
  framework: string;
  advanced: string;
  onAdvanced: (t: string) => void;
  disabled?: boolean;
}) {
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const [browse, setBrowse] = useState(false);
  const arg = findArg(schema, name);
  const kind = argKind(arg?.type);
  const choices = (arg?.choices ?? []).map(String);
  const pick = (n: string) => {
    setName(n);
    setRaw('');
    setOn(false);
    setError('');
  };
  const add = () => {
    if (name.trim() === '') return setError('Pick or type an argument name');
    if (schema.args.length > 0 && !arg) return setError(`“${name}” is not an argument of ${framework}`);
    const parsed = parseArgInput(arg, kind === 'bool' && choices.length === 0 ? `${on}` : raw);
    if (!parsed.ok) return setError(parsed.error);
    const next = withArg(advanced, framework, (arg ?? { name: name.trim() }).name, parsed.value);
    if (next === null) return setError('Fix the JSON above first');
    onAdvanced(next);
    pick('');
  };
  const def = arg ? showArg(arg.default) : '';
  return (
    <Box sx={{ padding: '0 22px 10px' }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, marginBottom: '4px' }}>Add an argument</Typography>
      <Stack direction={{ xs: 'column', md: 'row' }} gap={1} alignItems={{ md: 'flex-start' }}>
        <Box sx={{ flex: 1.2, minWidth: 0 }}>
          <NameInput
            entries={schema.args}
            value={name}
            onChange={(n) => {
              setName(n);
              setError('');
            }}
            label="Argument name"
            placeholder="Argument name"
            disabled={disabled}
          />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {choices.length > 0 ? (
            <TextField
              select
              size="small"
              fullWidth
              value={raw}
              disabled={disabled}
              onChange={(e) => setRaw(e.target.value)}
              inputProps={{ 'aria-label': 'Value' }}
              SelectProps={{ displayEmpty: true }}
            >
              <MenuItem value="" disabled>
                {def ? `default ${def}` : 'Choose a value'}
              </MenuItem>
              {choices.map((c) => (
                <MenuItem key={c} value={c}>
                  {c}
                </MenuItem>
              ))}
            </TextField>
          ) : kind === 'bool' ? (
            <Stack direction="row" alignItems="center" sx={{ height: 40 }}>
              <Switch
                size="small"
                checked={on}
                disabled={disabled}
                onChange={(e) => setOn(e.target.checked)}
                inputProps={{ 'aria-label': `${name || 'Argument'} on or off` }}
              />
              <Typography sx={text.secondary}>
                {on ? 'On' : 'Off'}
                {def ? ` · default ${def}` : ''}
              </Typography>
            </Stack>
          ) : (
            <TextField
              size="small"
              fullWidth
              value={raw}
              disabled={disabled}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={def ? `default ${def}` : arg ? arg.type : 'Value'}
              inputProps={{ 'aria-label': 'Value', spellCheck: false, style: { fontFamily: mono, fontSize: 12.5 } }}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
          )}
        </Box>
        <Button
          variant="outlined"
          color="secondary"
          size="small"
          onClick={add}
          disabled={disabled}
          sx={{ height: 40, textTransform: 'none' }}
        >
          Add to JSON
        </Button>
      </Stack>
      {error && (
        <Typography role="alert" sx={{ ...text.caption, color: color.danger, marginTop: '4px' }}>
          {error}
        </Typography>
      )}
      {arg && <ArgHelp schema={schema} name={arg.name} />}
      {!arg && schema.args.length > 0 && (
        <Box sx={{ marginTop: '6px' }}>
          {advanced.trim() === '' && name === '' && (
            <>
              <Typography sx={text.caption}>For example, from this engine:</Typography>
              {schema.args.slice(0, EXAMPLES).map((a) => (
                <Box
                  key={a.name}
                  component="button"
                  type="button"
                  disabled={disabled}
                  onClick={() => pick(a.name)}
                  aria-label={`Use ${a.name}`}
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
                  <EntryLine e={a} type={a.type} />
                </Box>
              ))}
            </>
          )}
        </Box>
      )}
      {schema.args.length > 0 && (
        <Button
          size="small"
          variant="text"
          color="secondary"
          disabled={disabled}
          onClick={() => setBrowse(true)}
          sx={{ textTransform: 'none', marginTop: '2px' }}
        >
          Browse all {schema.args.length} arguments
        </Button>
      )}
      <BrowseDialog
        open={browse}
        onClose={() => setBrowse(false)}
        onPick={pick}
        title={`Engine arguments (${schema.args.length})`}
        entries={schema.args}
      />
    </Box>
  );
}

/**
 * The Advanced JSON with the schema's help: argument names autocomplete inside
 * the text, the help of the argument under the cursor shows below it, and an
 * "Add an argument" row types a value to fit the argument.
 */
export function AdvancedEditor({
  advanced,
  onAdvanced,
  schema,
  framework,
  jsonError,
  issues,
  running,
  disabled,
}: {
  advanced: string;
  onAdvanced: (t: string) => void;
  schema: EngineSchema;
  framework: string | undefined;
  jsonError?: string;
  /** Names and types the schema refuses. */
  issues: ArgIssue[];
  /** The running Advanced remainder, as JSON; undefined when not reported. */
  running?: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const [active, setActive] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const pending = useRef<number | null>(null);

  const ctx = useMemo(() => keyAtCursor(advanced, cursor), [advanced, cursor]);
  const suggestions = useMemo(
    () => (ctx && !dismissed && schema.args.length > 0 ? searchEntries(schema.args, ctx.prefix, SUGGESTIONS) : []),
    [ctx, dismissed, schema.args],
  );
  const shown = suggestions.filter((s) => !(ctx && ctx.closed && s.name === ctx.word && ctx.prefix === ctx.word));

  useEffect(() => {
    if (pending.current !== null && ref.current) {
      ref.current.setSelectionRange(pending.current, pending.current);
      pending.current = null;
    }
  });

  const track = () => {
    setCursor(ref.current?.selectionStart ?? 0);
    setActive(-1);
    setDismissed(false);
  };
  const accept = (name: string) => {
    if (!ctx) return;
    const r = insertKey(advanced, ctx, name);
    pending.current = r.cursor;
    onAdvanced(r.text);
    setCursor(r.cursor);
    setActive(-1);
    ref.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (shown.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % shown.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? shown.length - 1 : a - 1));
    } else if ((e.key === 'Enter' && active >= 0) || e.key === 'Tab') {
      e.preventDefault();
      accept(shown[Math.max(active, 0)].name);
    } else if (e.key === 'Escape') {
      setDismissed(true);
    }
  };

  const help = ctx && findArg(schema, ctx.word) ? ctx.word : null;
  return (
    <Box sx={{ padding: '0 0 16px' }}>
      <Box sx={{ padding: '4px 22px 0' }}>
        <Stack direction="row" alignItems="center" gap={0.5}>
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Engine arguments (JSON)</Typography>
          <Tooltip title={advancedStory(framework)} arrow>
            <IconButton size="small" aria-label="About engine arguments" sx={{ padding: '2px' }}>
              <InfoOutlined sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Stack>
        <Typography sx={{ ...text.secondary, marginBottom: '6px' }}>
          JSON, merged with the settings above and applied when the model reloads.
          {framework && (
            <>
              {' '}
              Engine arguments go in{' '}
              <Box component="span" sx={{ fontFamily: mono }}>
                inference.{framework}
              </Box>
              .
            </>
          )}
          {running !== undefined && ' Running now: '}
          {running !== undefined && (
            <Box component="span" sx={{ fontFamily: mono }}>
              {running.replace(/\s+/g, ' ')}
            </Box>
          )}
        </Typography>
        <TextField
          multiline
          minRows={4}
          fullWidth
          value={advanced}
          disabled={disabled}
          inputRef={ref}
          onChange={(e) => {
            onAdvanced(e.target.value);
            setCursor(e.target.selectionStart ?? 0);
            setActive(-1);
            setDismissed(false);
          }}
          onSelect={track}
          onKeyDown={onKey}
          error={!!jsonError || issues.length > 0}
          helperText={jsonError || ' '}
          placeholder={framework ? `{\n  "inference": { "${framework}": { … } }\n}` : '{\n  "inference": { … }\n}'}
          inputProps={{
            'aria-label': 'Advanced settings as JSON',
            'aria-autocomplete': 'list',
            spellCheck: false,
            style: { fontFamily: mono, fontSize: 12.5 },
          }}
        />
        {issues.length > 0 && (
          <Box
            role="alert"
            component="ul"
            sx={{ margin: '0 0 6px', paddingLeft: '18px', color: color.danger, fontSize: 12.5 }}
          >
            {issues.map((i) => (
              <li key={i.path}>{i.message}</li>
            ))}
          </Box>
        )}
        {shown.length > 0 && (
          <Box
            role="listbox"
            aria-label="Argument suggestions"
            sx={{ border: hairline, borderRadius: '8px', overflow: 'hidden' }}
          >
            {shown.map((s, i) => (
              <Box
                key={s.name}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  accept(s.name);
                }}
                sx={{
                  padding: '6px 10px',
                  cursor: 'pointer',
                  backgroundColor: i === active ? color.primaryTint : 'transparent',
                  borderTop: i ? hairline : 0,
                  '&:hover': { backgroundColor: color.inset },
                }}
              >
                <EntryLine e={s} type={s.type} />
              </Box>
            ))}
            <Typography sx={{ ...text.caption, padding: '4px 10px', backgroundColor: color.inset }}>
              Arrow keys to choose, Tab or Enter to insert, Esc to close.
            </Typography>
          </Box>
        )}
        {help && shown.length === 0 && <ArgHelp schema={schema} name={help} />}
      </Box>
      {framework && (
        <Box sx={{ marginTop: 1.5, borderTop: hairline, paddingTop: 1.5 }}>
          <AddArgument
            schema={schema}
            framework={framework}
            advanced={advanced}
            onAdvanced={onAdvanced}
            disabled={disabled}
          />
        </Box>
      )}
    </Box>
  );
}
