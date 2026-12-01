import { useMemo, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Tooltip } from '@mui/material';

import { loadModel, nodeGpusPath, type ModelTask, type NodeGpus } from '~/api/modelControl';
import type { NodesView } from '~/api/types';
import { color, CouldNotRead, Loading, text } from '~/components/ui';
import { useView } from '~/hooks/useView';
import { useSession } from '~/session/SessionProvider';

import { ErrorNote, Note } from './ConfirmDialog';
import { GpuChips } from './GpuChips';
import { ModelPicker } from './ModelPicker';
import {
  buildOverrides,
  fieldsFromOverrides,
  formatDevices,
  parseAdvanced,
  toDeviceNumbers,
  validateFields,
  type FieldValues,
} from './overrides';
import { availabilityOn, collectModels, type PickerOption } from './picker';
import { SettingsForm } from './SettingsForm';
import { describeError, phaseOf } from './task';
import { TaskPanel } from './TaskPanel';
import { useTask } from './useTask';

function LoadBody({
  nodeId,
  offline,
  onClose,
  onLoaded,
}: {
  nodeId: string;
  offline?: boolean;
  onClose: () => void;
  onLoaded?: () => void;
}) {
  const { api } = useSession();
  const gpusView = useView<NodeGpus>(nodeGpusPath(nodeId), undefined, 0);
  const nodesView = useView<NodesView>('/nodes', undefined, 0);
  const models = useMemo(() => collectModels(nodesView.data?.items ?? []), [nodesView.data]);

  const [model, setModel] = useState<PickerOption | null>(null);
  const [devices, setDevices] = useState<string[]>([]);
  const [values, setValues] = useState<FieldValues>(fieldsFromOverrides(null));
  const [advanced, setAdvanced] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const [seed, setSeed] = useState<ModelTask | null>(null);
  const state = useTask(seed);

  const gpus = gpusView.data?.gpus ?? [];
  const freeIds = gpus.filter((g) => g.held_by === null).map((g) => g.device_id);
  const isOffline = offline || gpusView.data?.node_status === 'offline';
  const fieldErrors = validateFields(values);
  const adv = parseAdvanced(advanced);
  const avail = availabilityOn(model, nodeId);
  const ready =
    !!model && avail.loadable && devices.length > 0 && Object.keys(fieldErrors).length === 0 && adv.ok && !isOffline;

  const submit = async () => {
    if (!model || !adv.ok) return;
    setBusy(true);
    setError(null);
    const overrides = buildOverrides(values, adv.value);
    try {
      const task = await loadModel(api, nodeId, model, {
        device_ids: toDeviceNumbers(devices),
        ...(Object.keys(overrides).length > 0 && { overrides }),
      });
      setSeed(task);
    } catch (e) {
      setError(describeError(e, true));
    } finally {
      setBusy(false);
    }
  };

  const phase = state.task ? phaseOf(state.task) : null;
  const finished = phase === 'ready' || phase === 'failed' || phase === 'rolled_back';
  const close = () => {
    if (finished) onLoaded?.();
    onClose();
  };

  return (
    <>
      <DialogTitle id="load-title" sx={{ ...text.title }}>
        Load a model on {nodeId}
      </DialogTitle>
      <DialogContent dividers sx={{ padding: 0 }}>
        {seed ? (
          <Box sx={{ padding: 2.5 }}>
            <Typography sx={{ fontSize: 13, color: color.textSecondary, marginBottom: 1.5 }}>
              <b>{seed.model}</b> on GPU {formatDevices(seed.device_ids ?? devices)}
            </Typography>
            <TaskPanel state={state} onEdit={() => setSeed(null)} editLabel="Edit and try again" />
          </Box>
        ) : (
          <Box>
            <Box sx={{ padding: '18px 22px 0' }}>
              {isOffline && <Note title="The node is offline">Nothing can be loaded until its reports resume.</Note>}
              {(gpusView.loading && !gpusView.data) || (nodesView.loading && !nodesView.data) ? <Loading /> : null}
              {gpusView.error && <CouldNotRead what="the node’s GPUs" error={gpusView.error} />}
              {nodesView.error && <CouldNotRead what="the models nodes report" error={nodesView.error} />}
              <Box sx={{ marginTop: 1.5 }}>
                <ModelPicker
                  models={models}
                  nodeId={nodeId}
                  value={model}
                  onChange={setModel}
                  disabled={isOffline}
                  loading={nodesView.loading}
                />
              </Box>
              <Typography sx={{ fontSize: 13, fontWeight: 600, margin: '20px 0 4px' }}>GPU mapping</Typography>
              <Typography sx={{ ...text.secondary, marginBottom: '10px' }}>
                {freeIds.length > 0
                  ? `Free GPUs on this node: ${formatDevices(freeIds)}.`
                  : 'No GPU is free on this node. Unload a model to free some.'}
              </Typography>
              <GpuChips
                gpus={gpus}
                selected={devices}
                onChange={setDevices}
                disabled={isOffline}
                label={`GPUs for the new instance on ${nodeId}`}
              />
            </Box>
            <Typography sx={{ ...text.label, padding: '20px 22px 8px' }}>Settings, optional</Typography>
            <SettingsForm
              values={values}
              onValues={setValues}
              running={null}
              showRunning={false}
              vllm={false}
              errors={fieldErrors}
              advanced={advanced}
              onAdvanced={setAdvanced}
              advancedError={adv.ok ? undefined : adv.error}
              disabled={isOffline}
            />
            <Box sx={{ padding: '0 22px 16px' }}>
              {model && !avail.loadable && (
                <ErrorNote error={{ title: avail.reason ?? 'Cannot load this model here' }} />
              )}
              {error && <ErrorNote error={error} />}
              {model && avail.loadable && (
                <Note title="Starts at once.">Weights are downloaded to the node first if it does not have them.</Note>
              )}
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ padding: '12px 24px' }}>
        {!seed && (
          <Typography sx={{ ...text.secondary, flex: 1 }}>
            {model ? (
              <>
                <b>{model.name}</b> on {devices.length > 0 ? `GPU ${formatDevices(devices)}` : 'no GPU yet'}
              </>
            ) : (
              'Choose a model.'
            )}
          </Typography>
        )}
        <Button variant="outlined" color="secondary" onClick={close}>
          {seed ? 'Close' : 'Cancel'}
        </Button>
        {!seed && (
          <Button variant="contained" onClick={submit} disabled={!ready || busy}>
            Load
          </Button>
        )}
      </DialogActions>
    </>
  );
}

/**
 * "Load a model" for one node: a button that opens a modal over the page.
 * Pick a model, free GPUs and optional settings; progress and the result show
 * in the same modal. `onLoaded` runs when it is closed after a result.
 */
export function LoadModelButton({
  nodeId,
  offline,
  onLoaded,
}: {
  nodeId: string;
  offline?: boolean;
  onLoaded?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Stack direction="row" onClick={(e) => e.stopPropagation()}>
      <Tooltip title={offline ? 'The node is offline.' : ''}>
        <span>
          <Button size="small" variant="contained" disabled={offline} onClick={() => setOpen(true)}>
            Load a model
          </Button>
        </span>
      </Tooltip>
      {open && (
        <Dialog open fullWidth maxWidth="md" onClose={() => setOpen(false)} aria-labelledby="load-title">
          <LoadBody nodeId={nodeId} offline={offline} onClose={() => setOpen(false)} onLoaded={onLoaded} />
        </Dialog>
      )}
    </Stack>
  );
}
