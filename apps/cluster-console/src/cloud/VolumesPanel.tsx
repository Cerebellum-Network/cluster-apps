import { useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, TextField } from '@mui/material';

import { createVolume, deleteVolume, growVolume, type CloudVolume, type VolumeProvider } from '~/api/cloud';
import type { ConsoleApi } from '~/api/client';
import { color, Loading, Pill, RowsTable, text, type Column } from '~/components/ui';
import { ConfirmDialog, ErrorNote } from '~/modelControl/ConfirmDialog';

import { describeCloudError, gbWords, money, sizeWords, volumeAllows } from './hosts';
import { useVolumes } from './useVolumes';

type Error = { title: string; detail?: string } | null;

/** Runs one volume call inside a dialog: busy while it runs, its error kept in the dialog, closed and refreshed when it works. */
function useChange(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>(null);
  const run = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await call();
      onDone();
    } catch (e) {
      setError(describeCloudError(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, reset: () => setError(null) };
}

const positive = (v: string) => /^\d+$/.test(v) && Number(v) > 0;

function CreateDialog({
  api,
  providers,
  onClose,
  onDone,
}: {
  api: ConsoleApi;
  providers: VolumeProvider[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [provider, setProvider] = useState(providers[0]?.id ?? '');
  const [name, setName] = useState('');
  const [size, setSize] = useState('500');
  const [region, setRegion] = useState('');
  const change = useChange(onDone);
  const ok = !!provider && name.trim() !== '' && positive(size);
  return (
    <ConfirmDialog
      open
      title="New weights volume"
      confirmLabel="Create"
      busy={change.busy}
      disabled={!ok}
      error={change.error}
      onCancel={onClose}
      onConfirm={() =>
        change.run(() =>
          createVolume(api, { provider, name: name.trim(), size_gb: Number(size), region: region.trim() }),
        )
      }
    >
      <Stack gap={1.5} sx={{ paddingTop: 1 }}>
        {providers.length > 1 && (
          <TextField
            select
            size="small"
            label="Cloud"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            SelectProps={{ native: true }}
            InputLabelProps={{ shrink: true }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </TextField>
        )}
        <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          size="small"
          label="Size, GB"
          value={size}
          onChange={(e) => setSize(e.target.value)}
          error={size !== '' && !positive(size)}
          inputProps={{ inputMode: 'numeric' }}
        />
        <TextField
          size="small"
          label="Region"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          helperText="Machines must run in the same region to use it. Leave empty if the cloud has one region."
        />
      </Stack>
    </ConfirmDialog>
  );
}

function GrowDialog({
  api,
  volume,
  onClose,
  onDone,
}: {
  api: ConsoleApi;
  volume: CloudVolume;
  onClose: () => void;
  onDone: () => void;
}) {
  const [size, setSize] = useState(String(volume.size_gb + 100));
  const change = useChange(onDone);
  const ok = positive(size) && Number(size) > volume.size_gb;
  return (
    <ConfirmDialog
      open
      title={`Grow ${volume.name}`}
      confirmLabel="Grow"
      busy={change.busy}
      disabled={!ok}
      error={change.error}
      onCancel={onClose}
      onConfirm={() => change.run(() => growVolume(api, volume, Number(size)))}
    >
      <Typography sx={{ ...text.secondary, marginBottom: 1.5 }}>
        Now {gbWords(volume.size_gb)}. A volume can only get bigger.
      </Typography>
      <TextField
        size="small"
        fullWidth
        label="New size, GB"
        value={size}
        onChange={(e) => setSize(e.target.value)}
        error={size !== '' && !ok}
        inputProps={{ inputMode: 'numeric' }}
      />
    </ConfirmDialog>
  );
}

function DeleteDialog({
  api,
  volume,
  onClose,
  onDone,
}: {
  api: ConsoleApi;
  volume: CloudVolume;
  onClose: () => void;
  onDone: () => void;
}) {
  const change = useChange(onDone);
  return (
    <ConfirmDialog
      open
      danger
      title={`Delete ${volume.name}?`}
      confirmLabel="Delete"
      busy={change.busy}
      error={change.error}
      onCancel={onClose}
      onConfirm={() => change.run(() => deleteVolume(api, volume))}
    >
      <Typography sx={text.secondary}>The volume and the models on it are deleted. Nothing uses it now.</Typography>
    </ConfirmDialog>
  );
}

/** The volumes as a table; Grow and Delete show only where the volume lists them. */
export function VolumesTable({
  volumes,
  providers,
  onGrow,
  onDelete,
}: {
  volumes: CloudVolume[];
  providers: VolumeProvider[];
  onGrow: (v: CloudVolume) => void;
  onDelete: (v: CloudVolume) => void;
}) {
  const nameOf = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  const columns: Column<CloudVolume>[] = [
    {
      label: 'Volume',
      render: (v) => (
        <>
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{v.name}</Typography>
          <Typography sx={text.caption}>{[nameOf(v.provider), v.region].filter(Boolean).join(' · ')}</Typography>
        </>
      ),
    },
    { label: 'Size', render: (v) => sizeWords(v) },
    {
      label: 'Used by',
      render: (v) => (
        <>
          {v.attached_host ? (
            <Pill tone="primary">{v.attached_host.label}</Pill>
          ) : (
            <Typography sx={text.caption}>Not attached</Typography>
          )}
          {v.configured && <Pill tone="neutral">Used by offers</Pill>}
        </>
      ),
    },
    {
      label: 'Models on it',
      render: (v) =>
        v.models.length > 0 ? (
          v.models.map((m) => m.name).join(', ')
        ) : (
          <Typography sx={text.caption}>None known</Typography>
        ),
    },
    {
      label: 'Cost',
      render: (v) => (v.price_per_month === undefined ? '—' : `${money(v.price_per_month)}/mo`),
    },
    {
      label: '',
      render: (v) => (
        <Stack direction="row" gap={1} justifyContent="flex-end">
          {volumeAllows(v, 'grow') && (
            <Button size="small" variant="outlined" color="secondary" onClick={() => onGrow(v)}>
              Grow
            </Button>
          )}
          {volumeAllows(v, 'delete') && (
            <Button size="small" variant="outlined" color="error" onClick={() => onDelete(v)}>
              Delete
            </Button>
          )}
        </Stack>
      ),
    },
  ];

  return (
    <RowsTable
      rows={volumes}
      columns={columns}
      rowKey={(v) => `${v.provider}/${v.id}`}
      empty={<Typography sx={text.secondary}>No weights volumes yet.</Typography>}
    />
  );
}

type Dialog = { kind: 'create' } | { kind: 'grow' | 'delete'; volume: CloudVolume } | null;

/** One operator's weights volumes: the list with Grow and Delete where the operator allows them, and New volume. */
export function VolumesPanel({ api, onUnauthorized }: { api: ConsoleApi; onUnauthorized?: () => void }) {
  const volumes = useVolumes(api, onUnauthorized);
  const [dialog, setDialog] = useState<Dialog>(null);
  if (!volumes.loaded) return <Loading />;
  if (!volumes.data) {
    return <ErrorNote error={describeCloudError(volumes.error)} />;
  }
  const refreshError = volumes.error ? describeCloudError(volumes.error) : null;
  const { providers, errors } = volumes.data;
  const creatable = providers.filter((p) => p.supported);
  const nameOf = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  const done = () => {
    setDialog(null);
    volumes.refresh();
  };

  return (
    <>
      <Stack direction="row" alignItems="center" gap={1} sx={{ marginBottom: 1.5 }}>
        <Typography sx={{ ...text.secondary, flex: 1 }}>
          A weights volume keeps models between machines, so the next one starts warm.
        </Typography>
        {creatable.length > 0 && (
          <Button variant="contained" size="small" onClick={() => setDialog({ kind: 'create' })}>
            New volume
          </Button>
        )}
      </Stack>
      {refreshError && <ErrorNote error={refreshError} />}
      {Object.entries(errors ?? {}).map(([id, why]) => (
        <Typography key={id} sx={{ ...text.secondary, color: color.danger, marginBottom: 1 }}>
          Couldn’t read volumes from {nameOf(id)}: {why}
        </Typography>
      ))}
      <Box>
        <VolumesTable
          volumes={volumes.data.volumes}
          providers={providers}
          onGrow={(v) => setDialog({ kind: 'grow', volume: v })}
          onDelete={(v) => setDialog({ kind: 'delete', volume: v })}
        />
      </Box>
      {creatable.length === 0 && (
        <Typography sx={{ ...text.caption, marginTop: 1 }}>
          None of this operator’s clouds lets you create volumes here.
        </Typography>
      )}
      {dialog?.kind === 'create' && (
        <CreateDialog api={api} providers={creatable} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'grow' && (
        <GrowDialog api={api} volume={dialog.volume} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog api={api} volume={dialog.volume} onClose={() => setDialog(null)} onDone={done} />
      )}
    </>
  );
}
