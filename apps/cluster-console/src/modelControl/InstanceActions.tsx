import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Typography } from '@cluster-apps/ui';
import { Button, Snackbar, Stack, Tooltip } from '@mui/material';

import { unloadModel, type ModelRef } from '~/api/modelControl';
import { useSession } from '~/session/SessionProvider';

import { ConfirmDialog, Note } from './ConfirmDialog';
import { formatDevices } from './overrides';
import { settingsUrl } from './location';
import { describeError } from './task';

/** An instance's state, as a node reports it, decides what can be done to it now. */
export function unloadBlock(status: string | undefined, offline?: boolean): string | null {
  if (offline) return 'The node is offline.';
  if (status === 'loading' || status === 'unloading') return `The model is ${status}.`;
  if (status === 'pending') return 'The model is already unloaded.';
  return null;
}

/**
 * Settings and Unload for one model instance on a node: render it in the
 * instance's row. Settings opens the instance's page; Unload confirms in a
 * modal. `onChanged` runs after an unload, so the table reads again.
 */
export function InstanceActions({
  nodeId,
  model,
  deviceIds,
  offline,
  onChanged,
  showSettings = true,
  onUnloaded,
}: {
  nodeId: string;
  model: ModelRef & { status?: string };
  /** The GPUs it holds, for the confirmation's words. */
  deviceIds?: string[] | null;
  offline?: boolean;
  onChanged?: () => void;
  showSettings?: boolean;
  /** After a successful unload (the settings page goes back to the node). */
  onUnloaded?: () => void;
}) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof describeError> | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const blocked = unloadBlock(model.status, offline);

  const unload = async () => {
    setBusy(true);
    setError(null);
    try {
      await unloadModel(api, nodeId, model);
      setOpen(false);
      setDone(`Unloaded ${model.name} from ${nodeId}`);
      onChanged?.();
      onUnloaded?.();
    } catch (e) {
      setError(describeError(e, true));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack direction="row" spacing={1} onClick={(e) => e.stopPropagation()}>
      {showSettings && (
        <Button size="small" variant="outlined" color="secondary" component={Link} to={settingsUrl(nodeId, model)}>
          Settings
        </Button>
      )}
      <Tooltip title={blocked ?? ''}>
        <span>
          <Button size="small" variant="outlined" color="error" disabled={!!blocked} onClick={() => setOpen(true)}>
            Unload
          </Button>
        </span>
      </Tooltip>
      <ConfirmDialog
        open={open}
        title={`Unload ${model.name}?`}
        confirmLabel="Unload"
        danger
        busy={busy}
        error={error}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
        onConfirm={unload}
      >
        <Typography sx={{ fontSize: 14 }}>
          It leaves {deviceIds && deviceIds.length > 0 ? `GPU ${formatDevices(deviceIds)}` : 'its GPUs'} on {nodeId}.
          Weights stay on the node.
        </Typography>
        <Note title="Calls to this instance fail from now on.">Load it again from Load a model.</Note>
      </ConfirmDialog>
      <Snackbar open={!!done} autoHideDuration={5000} onClose={() => setDone(null)} message={done} />
    </Stack>
  );
}
