import { useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Autocomplete, Dialog, DialogContent, DialogTitle, IconButton, InputAdornment, TextField } from '@mui/material';
import { Close, Search } from '@mui/icons-material';

import { color, hairline, mono, Pill, text } from '~/components/ui';

import { searchEntries, showArg, type Entry } from './engineSchema';

/** One entry as a suggestion or list row: its name, its default, then its help. */
export function EntryLine({ e, type }: { e: Entry & { type?: string }; type?: string }) {
  const def = showArg(e.default);
  return (
    <Box sx={{ minWidth: 0, width: '100%' }}>
      <Stack direction="row" gap={1} alignItems="baseline" flexWrap="wrap">
        <Box component="span" sx={{ fontFamily: mono, fontSize: 12.5, fontWeight: 600 }}>
          {e.name}
        </Box>
        {(type || e.type) && <Typography sx={text.caption}>{type ?? e.type}</Typography>}
        {def !== '' && <Typography sx={text.caption}>default {def}</Typography>}
        {e.source === 'backend' && (
          <Pill title="Handled by the inference backend itself, not passed to the engine">backend</Pill>
        )}
      </Stack>
      {e.help && (
        <Typography
          sx={{
            ...text.caption,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {e.help}
        </Typography>
      )}
    </Box>
  );
}

/**
 * A name field that suggests entries from the schema (name, default and help
 * in each suggestion) and takes any text: a name the schema does not list is
 * the validator's to judge, not the field's.
 */
export function NameInput({
  entries,
  value,
  onChange,
  placeholder,
  label,
  error,
  disabled,
}: {
  entries: readonly (Entry & { type?: string })[];
  value: string;
  onChange: (name: string) => void;
  placeholder?: string;
  label: string;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <Autocomplete
      freeSolo
      size="small"
      disabled={disabled}
      options={entries as (Entry & { type?: string })[]}
      inputValue={value}
      onInputChange={(_, v, reason) => (reason === 'reset' ? undefined : onChange(v))}
      onChange={(_, v) => {
        if (v && typeof v !== 'string') onChange(v.name);
      }}
      filterOptions={(opts, s) => searchEntries(opts, s.inputValue, 40)}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)}
      isOptionEqualToValue={(a, b) => a.name === b.name}
      renderOption={(props, o) => (
        <li {...props} key={o.name}>
          <EntryLine e={o} />
        </li>
      )}
      slotProps={{ paper: { sx: { minWidth: 360 } } }}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={placeholder}
          error={!!error}
          helperText={error || undefined}
          inputProps={{
            ...params.inputProps,
            'aria-label': label,
            spellCheck: false,
            style: { fontFamily: mono, fontSize: 12.5 },
          }}
        />
      )}
    />
  );
}

/** A searchable list of everything the schema offers: name, default and help; a click picks one. */
export function BrowseDialog({
  open,
  onClose,
  onPick,
  title,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (name: string) => void;
  title: string;
  entries: readonly (Entry & { type?: string })[];
}) {
  const [q, setQ] = useState('');
  const shown = searchEntries(entries, q);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-label={title}>
      <DialogTitle sx={{ fontSize: 16, paddingBottom: 1 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          {title}
          <IconButton size="small" onClick={onClose} aria-label="Close">
            <Close fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent sx={{ padding: 0 }}>
        <Box sx={{ padding: '0 24px 10px' }}>
          <TextField
            autoFocus
            size="small"
            fullWidth
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or description"
            inputProps={{ 'aria-label': 'Search' }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          <Typography sx={{ ...text.caption, marginTop: '6px' }} role="status">
            {shown.length === entries.length ? `${entries.length} in all` : `${shown.length} of ${entries.length}`}.
            Click one to add it.
          </Typography>
        </Box>
        <Box sx={{ maxHeight: 420, overflow: 'auto' }}>
          {shown.map((e) => (
            <Box
              key={e.name}
              component="button"
              type="button"
              onClick={() => {
                onPick(e.name);
                onClose();
              }}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '8px 24px',
                border: 0,
                borderTop: hairline,
                background: 'transparent',
                cursor: 'pointer',
                font: 'inherit',
                '&:hover, &:focus-visible': { backgroundColor: color.inset },
              }}
            >
              <EntryLine e={e} />
            </Box>
          ))}
          {shown.length === 0 && (
            <Typography sx={{ ...text.secondary, padding: '8px 24px 16px' }}>Nothing matches “{q}”.</Typography>
          )}
        </Box>
      </DialogContent>
    </Dialog>
  );
}
