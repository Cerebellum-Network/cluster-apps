import { useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, Snackbar } from '@mui/material';

import { extendHost, stopHost, type CloudHost } from '~/api/cloud';
import { Pill, Status, text } from '~/components/ui';
import { ConfirmDialog, ErrorNote, Note } from '~/modelControl/ConfirmDialog';
import { useSession } from '~/session/SessionProvider';

import {
  canExtend,
  canStop,
  describeCloudError,
  formatTimeLeft,
  hostStatusWords,
  hostTone,
  money,
  timeLeftMs,
} from './hosts';

const EXTEND_MINUTES = 60;

/**
 * One cloud host in a node row: its provider, its status until its node has
 * joined the cluster, when it auto-stops, what it cost so far, and Extend 1h
 * and Stop host. A failed host shows its error.
 */
export function HostLine({
  host,
  providerName,
  joined,
  inColumns,
  now,
  onChanged,
}: {
  host: CloudHost;
  providerName: string;
  joined: boolean;
  /** The row's own Provider and Status columns already say the provider and the status. */
  inColumns?: boolean;
  now: number;
  onChanged: () => void;
}) {
  const { api } = useSession();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<'extend' | 'stop' | null>(null);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const live = host.status !== 'failed' && host.status !== 'stopping' && host.status !== 'stopped';
  const settledAndJoined = host.status === 'running' && joined;

  const run = async (kind: 'extend' | 'stop') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'extend') {
        await extendHost(api, host.id, EXTEND_MINUTES);
        setDone(`Extended ${host.name} by 1 h`);
      } else {
        await stopHost(api, host.id);
        setConfirm(false);
        setDone(`Stopping ${host.name}`);
      }
      onChanged();
    } catch (e) {
      setError(describeCloudError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box onClick={(e) => e.stopPropagation()} sx={{ cursor: 'default' }}>
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
        {!inColumns && (
          <Pill tone="primary" title="Started from the console at this cloud provider">
            {providerName}
          </Pill>
        )}
        {!inColumns && !settledAndJoined && (
          <Status tone={hostTone(host, joined)}>{hostStatusWords(host, joined)}</Status>
        )}
        {live && (
          <Typography sx={text.caption}>auto-stops in {formatTimeLeft(timeLeftMs(host.expires_at, now))}</Typography>
        )}
        <Typography sx={text.caption}>
          {money(host.cost_so_far)} so far · {money(host.price_per_hour)}/h
        </Typography>
      </Stack>
      {(canExtend(host) || canStop(host)) && (
        <Stack direction="row" gap={1} sx={{ marginTop: '6px', '& .MuiButton-root': { whiteSpace: 'nowrap' } }}>
          {canExtend(host) && (
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              disabled={busy !== null}
              onClick={() => run('extend')}
            >
              Extend 1h
            </Button>
          )}
          {canStop(host) && (
            <Button
              size="small"
              variant="outlined"
              color="error"
              disabled={busy !== null}
              onClick={() => setConfirm(true)}
            >
              Stop host
            </Button>
          )}
        </Stack>
      )}
      {host.error && (
        <Box sx={{ maxWidth: 560 }}>
          <ErrorNote error={{ title: 'The host failed', detail: host.error }} />
        </Box>
      )}
      {error && !confirm && (
        <Box sx={{ maxWidth: 560 }}>
          <ErrorNote error={error} />
        </Box>
      )}
      <ConfirmDialog
        open={confirm}
        title={`Stop ${host.name}?`}
        confirmLabel="Stop host"
        danger
        busy={busy === 'stop'}
        error={error}
        onCancel={() => {
          setConfirm(false);
          setError(null);
        }}
        onConfirm={() => run('stop')}
      >
        <Typography sx={{ fontSize: 14 }}>Stopping deletes the machine. The weights volume is kept.</Typography>
        {host.node_id && <Note title="The node leaves the cluster.">Calls to its models fail from now on.</Note>}
      </ConfirmDialog>
      <Snackbar open={!!done} autoHideDuration={5000} onClose={() => setDone(null)} message={done} />
    </Box>
  );
}
