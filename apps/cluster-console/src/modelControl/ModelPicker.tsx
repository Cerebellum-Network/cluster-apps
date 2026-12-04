import { useMemo } from 'react';
import { Box, Typography } from '@cluster-apps/ui';
import { Autocomplete, TextField } from '@mui/material';

import { color, Pill } from '~/components/ui';

import { availabilityOn, pickerOptions, refKey, type CatalogModel, type PickerOption } from './picker';

/**
 * Search the models the nodes report (the registry has no list route), or type
 * `bucket/name/version` for one nobody reports. A model the node already holds
 * is listed but cannot be chosen.
 */
export function ModelPicker({
  models,
  nodeId,
  value,
  onChange,
  disabled,
  loading,
}: {
  models: CatalogModel[];
  nodeId: string;
  value: PickerOption | null;
  onChange: (m: PickerOption | null) => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const known = useMemo(() => models, [models]);
  return (
    <Autocomplete<PickerOption>
      options={known}
      value={value}
      disabled={disabled}
      loading={loading}
      onChange={(_, v) => onChange(v)}
      filterOptions={(_, state) => pickerOptions(known, state.inputValue)}
      isOptionEqualToValue={(a, b) => a.key === b.key}
      getOptionLabel={(o) => o.key}
      getOptionDisabled={(o) => !availabilityOn(o, nodeId).loadable}
      noOptionsText="No model matches. Type bucket/name/version to load one the nodes do not list."
      renderInput={(params) => (
        <TextField
          {...params}
          size="small"
          label="Model"
          placeholder="Search by name, or type bucket/name/version"
          helperText="Models any node of the cluster reports. A different build is a different model."
        />
      )}
      renderOption={(props, o) => {
        const a = availabilityOn(o, nodeId);
        return (
          <Box
            component="li"
            {...props}
            key={o.key}
            sx={{ display: 'flex', gap: 1.5, justifyContent: 'space-between' }}
          >
            <Box minWidth={0}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{o.name}</Typography>
              <Typography sx={{ fontSize: 12, color: color.textSecondary }}>
                bucket {o.bucket} · {o.version}
                {o.typed ? ' · not listed by any node' : ` · on ${o.on.length} node${o.on.length === 1 ? '' : 's'}`}
              </Typography>
            </Box>
            {!a.loadable && (
              <Pill tone="neutral" title={a.reason}>
                {a.status} here
              </Pill>
            )}
          </Box>
        );
      }}
      fullWidth
    />
  );
}

export { refKey };
