import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, IconButton, Tooltip } from '@mui/material';
import { ArrowBack } from '@mui/icons-material';

import type { NodesView } from '~/api/types';
import {
  reloadModel,
  settingsPath,
  type EngineSchema,
  type ModelSettings as Settings,
  type ModelTask,
} from '~/api/modelControl';
import { ago, nodeLabel } from '~/format';
import { color, CouldNotRead, Loading, Mono, PageHeader, Panel, Pill, Status, text, type Tone } from '~/components/ui';
import { useView } from '~/hooks/useView';
import { useSession } from '~/session/SessionProvider';
import { ConfirmDialog, ErrorNote, Note } from '~/modelControl/ConfirmDialog';
import { GpuChips } from '~/modelControl/GpuChips';
import { InstanceActions } from '~/modelControl/InstanceActions';
import { inferenceNodeUrl } from '~/modelControl/location';
import {
  buildOverrides,
  engineChoice,
  engineFields,
  envOf,
  extraFromOverrides,
  FIELDS,
  fieldsFromOverrides,
  formatDevices,
  runningValues,
  parseAdvanced,
  planReload,
  showValue,
  validateFields,
  type EngineChoice,
  type FieldDef,
  type FieldValues,
  withoutEngineBlocks,
  withoutEngineEnv,
} from '~/modelControl/overrides';
import { EngineSelect } from '~/modelControl/EngineSelect';
import { SettingsForm } from '~/modelControl/SettingsForm';
import { describeError, phaseOf, revertBody } from '~/modelControl/task';
import { StepsStrip, TaskPanel } from '~/modelControl/TaskPanel';
import { EngineLog } from '~/modelControl/EngineLog';
import { LastChangeNote } from '~/modelControl/LastChangeNote';
import { EngineArgsPanel } from '~/modelControl/EngineArgsPanel';
import {
  EMPTY_SCHEMA,
  envFromRows,
  envRowsFrom,
  reservedNames,
  resolvedValue,
  validateArgs,
  validateEnvRows,
  type EnvRow,
  type Resolved,
} from '~/modelControl/engineSchema';
import { failed, ModelError } from '~/modelControl/ModelError';
import { useEngineSchema } from '~/modelControl/useEngineSchema';
import { loadSteps } from '~/modelControl/progress';
import { useNow } from '~/modelControl/useNow';
import { useTask } from '~/modelControl/useTask';

const STATE_TONE: Record<string, Tone> = {
  ready: 'success',
  loading: 'primary',
  unloading: 'primary',
  error: 'danger',
  degraded: 'warning',
};
const STATE_WORD: Record<string, string> = { pending: 'Unloaded' };

const word = (s: string) => STATE_WORD[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

/** `Inference / node / model`, both first crumbs links, and a back arrow to the node's row. */
function Crumbs({ nodeId, nodeName, model }: { nodeId: string; nodeName: string; model: string }) {
  const link = { color: color.primaryDark, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } };
  return (
    <Stack direction="row" alignItems="center" spacing={1} sx={{ marginBottom: 1.5 }}>
      <Tooltip title={`Back to ${nodeName}`}>
        <IconButton
          component={Link}
          to={inferenceNodeUrl(nodeId)}
          size="small"
          aria-label={`Back to ${nodeName} on Inference`}
        >
          <ArrowBack sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
      <Typography component="nav" aria-label="Breadcrumb" sx={{ fontSize: 13, color: color.textSecondary }}>
        <Box component={Link} to="/inference" sx={link}>
          Inference
        </Box>
        {' / '}
        <Box component={Link} to={inferenceNodeUrl(nodeId)} sx={link} title={nodeId}>
          {nodeName}
        </Box>
        {' / '}
        <span aria-current="page">{model}</span>
      </Typography>
    </Stack>
  );
}

/** The editable form of one instance. Remounted (by `key`) when what runs changes. */
function Editor({
  nodeId,
  nodeName,
  s,
  locked,
  loading,
  schema,
  choice,
  onSelectEngine,
  onApplied,
  editorRef,
}: {
  nodeId: string;
  nodeName: string;
  s: Settings;
  /** Why nothing can be edited now, or null. */
  locked: string | null;
  /** The model is loading: the form stays editable, only Apply waits. */
  loading: boolean;
  schema: EngineSchema;
  /** The engine the settings are for: the running one, or the one picked in the selector. */
  choice: EngineChoice;
  onSelectEngine: (framework: string | null) => void;
  onApplied: (t: ModelTask) => void;
  editorRef: React.RefObject<HTMLDivElement>;
}) {
  const { api } = useSession();
  const { framework, switching } = choice;
  const engine = useMemo(() => engineFields(framework, schema), [framework, schema]);
  const defs = useMemo(() => [...FIELDS, ...engine], [engine]);
  const running = useMemo(() => (s.overrides_reported ? fieldsFromOverrides(s.overrides, defs) : null), [s, defs]);
  const runningExtra = useMemo(() => JSON.stringify(extraFromOverrides(s.overrides, defs)), [s, defs]);
  const initialDevices = useMemo(() => s.device_ids ?? [], [s]);

  const [devices, setDevices] = useState<string[]>(initialDevices);
  // Only the fields the user edited; every other field reads empty and keeps what runs.
  const [fieldEdits, setFieldEdits] = useState<FieldValues>({});
  // Another engine starts from nothing of the running one's: its argument blocks and its own environment variables (not NCCL_*, CUDA_*, ...) are not carried over.
  const initialAdvanced = () => {
    const e = extraFromOverrides(s.overrides, defs);
    const kept = switching ? withoutEngineBlocks(e, choice.available) : e;
    return Object.keys(kept).length > 0 ? JSON.stringify(kept, null, 2) : '';
  };
  const [advanced, setAdvanced] = useState(initialAdvanced);
  const runningEnv = useMemo(() => (s.overrides_reported ? envOf(s.overrides) : {}), [s]);
  const initialEnv = () => envRowsFrom(switching ? withoutEngineEnv(runningEnv, choice.running) : runningEnv);
  const [envRows, setEnvRows] = useState<EnvRow[]>(initialEnv);
  const envId = useRef(1000);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);

  const values = useMemo<FieldValues>(
    () => ({ ...(running ?? fieldsFromOverrides(null, defs)), ...fieldEdits }),
    [running, fieldEdits, defs],
  );
  const fieldErrors = validateFields(fieldEdits, defs);
  const adv = parseAdvanced(advanced, defs, framework);
  const envErrors = validateEnvRows(envRows, schema.allowed_prefixes, reservedNames(schema.env));
  const envOk = Object.keys(envErrors).length === 0;
  // The engine named in the running settings stays unless another is picked.
  const named = typeof s.overrides?.framework === 'string' ? s.overrides.framework : null;
  const next =
    adv.ok && envOk
      ? buildOverrides(values, adv.value, defs, envFromRows(envRows), switching ? framework : named)
      : null;
  const argIssues = next ? validateArgs(next, framework, schema) : [];
  const plan = next
    ? planReload({
        currentDevices: s.device_ids,
        currentOverrides: s.overrides_reported ? s.overrides : null,
        devices,
        overrides: next,
        effective: runningValues(s, defs),
        defs,
      })
    : null;
  const edits = plan ? plan.changes.length + (plan.gpuChange ? 1 : 0) : 0;
  const invalid =
    Object.keys(fieldErrors).length > 0 || !adv.ok || !envOk || argIssues.length > 0 || devices.length === 0;
  const dirty = !!plan && !plan.empty;

  const discard = () => {
    setDevices(initialDevices);
    setFieldEdits({});
    onSelectEngine(null);
    setEnvRows(envRowsFrom(runningEnv));
    const e = extraFromOverrides(s.overrides, defs);
    setAdvanced(Object.keys(e).length > 0 ? JSON.stringify(e, null, 2) : '');
    setError(null);
  };

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      onApplied(await reloadModel(api, nodeId, s.model, plan.body));
      setConfirm(false);
    } catch (e) {
      setError(describeError(e, true));
    } finally {
      setBusy(false);
    }
  };

  const resolved = (def: FieldDef): Resolved | undefined =>
    resolvedValue(s.engine_config_resolved, s.engine_config, def.key) ??
    (def.id === 'context' && s.max_model_len ? { text: `${s.max_model_len}`, from: 'model' } : undefined);
  const applyBlock = loading ? 'Apply after the current load finishes' : null;

  return (
    <div ref={editorRef}>
      <Panel
        flush
        title="Settings"
        subtitle="Left: what runs now. Right: your edit. Nothing changes until you apply."
        actions={edits > 0 ? <Pill tone="primary">{edits} edited</Pill> : undefined}
      >
        <LastChangeNote change={s.last_change} log={s.load} />
        <Box sx={{ padding: '4px 22px 18px' }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, marginBottom: 1 }}>GPU mapping</Typography>
          <GpuChips
            gpus={s.gpus}
            selected={devices}
            onChange={setDevices}
            disabled={!!locked}
            label={`GPUs for ${s.model.name} on ${nodeName}`}
            current={s.device_ids}
          />
        </Box>
        <EngineSelect choice={choice} onSelect={onSelectEngine} disabled={!!locked} />
        <SettingsForm
          values={fieldEdits}
          onValues={setFieldEdits}
          running={running}
          resolvedText={resolved}
          schema={schema}
          framework={framework}
          argIssues={argIssues}
          env={{
            rows: envRows,
            onRows: setEnvRows,
            nextId: () => envId.current++,
            running: runningEnv,
            inEffect: s.engine_env,
            schema,
            errors: envErrors,
          }}
          engine={engine}
          errors={fieldErrors}
          advanced={advanced}
          onAdvanced={setAdvanced}
          advancedError={adv.ok ? undefined : adv.error}
          runningAdvanced={s.overrides_reported ? runningExtra : undefined}
          disabled={!!locked}
        />
        {!s.overrides_reported && (
          <Box sx={{ padding: '0 22px 12px' }}>
            <Typography sx={text.secondary}>
              This node does not report the settings it runs with. Untouched, they stay as they are; anything you set
              replaces them whole.
            </Typography>
          </Box>
        )}
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          gap={2}
          flexWrap="wrap"
          sx={{ padding: '14px 22px', borderTop: `1px solid ${color.border}`, backgroundColor: color.inset }}
        >
          <Typography sx={{ fontSize: 13 }}>
            {locked ? (
              <b>{locked}</b>
            ) : applyBlock ? (
              <b>{applyBlock}</b>
            ) : invalid ? (
              <b>
                {devices.length === 0
                  ? 'Pick at least one GPU to apply.'
                  : !adv.ok
                    ? 'Fix the Advanced JSON to apply.'
                    : !envOk
                      ? 'Fix the Engine environment to apply.'
                      : argIssues.length > 0
                        ? 'Fix the engine arguments to apply.'
                        : 'Fix the highlighted settings to apply.'}
              </b>
            ) : dirty ? (
              <>
                <b>
                  {edits} change{edits === 1 ? '' : 's'}
                </b>{' '}
                to {s.model.name} on {nodeName}. Calls fail while it reloads.
              </>
            ) : (
              'No changes.'
            )}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" color="secondary" onClick={discard} disabled={!dirty || !!locked}>
              Discard edits
            </Button>
            <Button
              variant="contained"
              onClick={() => setConfirm(true)}
              disabled={!dirty || invalid || !!locked || !!applyBlock}
            >
              Apply
            </Button>
          </Stack>
        </Stack>
      </Panel>

      <ConfirmDialog
        open={confirm}
        title={`Reload ${s.model.name} with these settings?`}
        confirmLabel="Reload"
        busy={busy}
        error={error}
        onCancel={() => {
          setConfirm(false);
          setError(null);
        }}
        onConfirm={apply}
      >
        <Typography sx={{ fontSize: 14, marginBottom: 1.5 }}>
          The engine unloads it{s.device_ids ? ` from GPU ${formatDevices(s.device_ids)}` : ''} and loads it again with
          the settings below.
        </Typography>
        <Box component="ul" sx={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {plan?.gpuChange && (
            <Change
              label="GPUs"
              from={formatDevices(plan.gpuChange.from)}
              to={`${formatDevices(plan.gpuChange.to)} · tensor parallel ${plan.gpuChange.to.length}`}
            />
          )}
          {plan?.changes.map((c) => (
            <Change key={c.path} label={c.label} from={showValue(c.from)} to={showValue(c.to)} />
          ))}
        </Box>
        <Note title="Calls to this instance fail while it reloads.">
          Typically a few minutes. If the new settings do not come up, the previous ones are put back.
        </Note>
      </ConfirmDialog>
    </div>
  );
}

/** The model is loading (a restart, a load from elsewhere) and no reload of ours is: what the node says it is doing. */
function LoadingNow({ s }: { s: Settings }) {
  const now = useNow(true);
  const steps = loadSteps(s.load, now);
  if (!steps) return null;
  return (
    <Panel
      title="Loading"
      subtitle="What the node reports. This page reads it again every 10 seconds."
      actions={<Pill tone="primary">Loading</Pill>}
    >
      <StepsStrip steps={steps} />
      <EngineLog load={s.load} />
    </Panel>
  );
}

function Change({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <Box
      component="li"
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 2,
        padding: '6px 0',
        borderTop: `1px solid ${color.grid}`,
        fontSize: 13,
      }}
    >
      <span>{label}</span>
      <span>
        <Box component="s" sx={{ color: color.textTertiary }}>
          {from}
        </Box>
        {' → '}
        <b>{to}</b>
      </span>
    </Box>
  );
}

/**
 * One model instance on one node (`/inference/nodes/:nodeId/models/:bucket/:name/:version`):
 * what runs now against an edit, one Apply that reloads, and the reload's
 * progress and result on the same page.
 */
export function ModelSettings() {
  const { nodeId = '', bucket = '', name = '', version = '' } = useParams();
  const ref = useMemo(() => ({ bucket, name, version }), [bucket, name, version]);
  const { api } = useSession();
  const navigate = useNavigate();
  const [seed, setSeed] = useState<ModelTask | null>(null);
  const state = useTask(seed);
  const { gone } = state;
  // Read again every 10 s while the model loads, so the engine's step moves on this page.
  const [loadingNow, setLoadingNow] = useState(false);
  const sv = useView<Settings>(settingsPath(nodeId, ref), undefined, loadingNow ? 10_000 : 0);
  const s = sv.data;
  const isLoadingNow = s?.load?.phase === 'loading' || s?.load?.phase === 'downloading';
  const followModel = isLoadingNow || (gone && s?.status !== 'ready' && s?.status !== 'error');
  useEffect(() => setLoadingNow(followModel), [followModel]);
  // The settings carry only the node id; its host is in the nodes view.
  const nodes = useView<NodesView>('/nodes', undefined, 0);
  const nodeName = nodeLabel(nodeId, nodes.data?.items.find((n) => n.id === nodeId)?.host);

  const [editorKey, setEditorKey] = useState(0);
  // The engine picked in the selector; null while the running one stands. The settings, their schema and their
  // validation all follow it.
  const [selected, setSelected] = useState<string | null>(null);
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState<{ title: string; detail?: string } | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);

  // When a reload ends, read the instance again: the form then shows what runs now.
  // A task the resource manager no longer knows is not an error: the model's own state says how it went.
  const task = gone ? null : state.task;
  const phase = task ? phaseOf(task) : null;
  const { refresh } = sv;
  // The form is rebuilt from the answer that follows the end of a reload, not the one before it.
  const staleAt = useRef<Date | null | undefined>(undefined);
  useEffect(() => {
    if ((phase && phase !== 'working') || gone) {
      staleAt.current = sv.updatedAt;
      refresh();
    }
    // sv.updatedAt is read once, at the moment the reload ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, gone, refresh]);
  useEffect(() => {
    if (staleAt.current !== undefined && sv.updatedAt !== staleAt.current) {
      staleAt.current = undefined;
      setEditorKey((k) => k + 1);
      setSelected(null);
    }
  }, [sv.updatedAt]);

  const revert = async () => {
    const body = revertBody(s?.last_working);
    if (!body) return;
    setReverting(true);
    setRevertError(null);
    try {
      setSeed(await reloadModel(api, nodeId, ref, body));
    } catch (e) {
      setRevertError(describeError(e, true));
    } finally {
      setReverting(false);
    }
  };

  const offline = s?.node_status === 'offline';
  const working = phase === 'working';
  const loading = working || isLoadingNow || s?.status === 'loading';
  // Loading never locks the form, only Apply; what does lock it is a node that cannot be reloaded for another reason.
  const locked = !s
    ? null
    : offline
      ? 'The node is offline. Nothing can change until its reports resume.'
      : !s.can_reload && !loading
        ? `Cannot reload now: ${s.blocked_reason ?? 'blocked'}.`
        : null;
  const choice = engineChoice(s ?? {}, selected);
  const { schema, ready: schemaReady } = useEngineSchema(nodeId, choice.framework);

  return (
    <Box>
      <Crumbs nodeId={nodeId} nodeName={nodeName} model={name} />
      <PageHeader
        title={name}
        subtitle={
          <>
            <Mono>
              {bucket} / {name} / {version}
            </Mono>
            {' · '}
            <span title={nodeId}>{nodeName}</span>
            {s?.device_ids && s.device_ids.length > 0 ? ` · GPU ${formatDevices(s.device_ids)}` : ''}
            {s?.max_model_len ? ` · ${s.max_model_len.toLocaleString('en-US')} tokens of context` : ''}
          </>
        }
        updatedAt={sv.updatedAt}
        onRefresh={sv.refresh}
        refreshing={sv.loading}
        actions={
          <>
            {s && (
              <Status tone={offline ? 'neutral' : working ? 'primary' : (STATE_TONE[s.status] ?? 'neutral')}>
                {offline ? 'Node offline' : working ? 'Reloading' : word(s.status)}
              </Status>
            )}
            {s && (
              <InstanceActions
                nodeId={nodeId}
                model={{ ...ref, status: s.status }}
                deviceIds={s.device_ids}
                offline={offline}
                showSettings={false}
                onChanged={sv.refresh}
                onUnloaded={() => navigate(inferenceNodeUrl(nodeId))}
              />
            )}
          </>
        }
      />

      {sv.error && !s && (
        <Stack spacing={2}>
          <CouldNotRead what="this model’s settings" error={sv.error} />
          <Typography sx={text.secondary}>
            The node may not report this model. <Link to={inferenceNodeUrl(nodeId)}>Back to {nodeName}</Link>
          </Typography>
        </Stack>
      )}
      {!s && !sv.error && <Loading />}

      {s && (
        <Stack spacing={2.5}>
          {offline && (
            <Note title="The node is offline">
              Reports stopped {ago(s.last_seen)}. What follows is its last report; nothing can change until they resume.
            </Note>
          )}
          {task && (
            <TaskPanel
              state={state}
              progress={s}
              lastWorking={s.last_working}
              onRevert={revert}
              reverting={reverting}
              revertError={revertError}
              onEdit={() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            />
          )}
          {!task && isLoadingNow && <LoadingNow s={s} />}
          {failed(s) && !working && (
            <Box
              role="alert"
              sx={{ padding: '10px 14px', borderRadius: '10px', backgroundColor: '#FBE9E7', color: color.danger }}
            >
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>The model failed</Typography>
              {s.error ? (
                <ModelError p={s} />
              ) : (
                <Typography sx={{ fontSize: 12.5 }}>The node gave no reason.</Typography>
              )}
              <EngineLog load={s.load} />
            </Box>
          )}
          {sv.error && <ErrorNote error={describeError(sv.error, false)} />}
          <EngineArgsPanel report={s} overrides={s.overrides} schema={choice.switching ? EMPTY_SCHEMA : schema} />
          <Editor
            key={`${editorKey}:${schemaReady}:${choice.framework}`}
            nodeId={nodeId}
            nodeName={nodeName}
            s={s}
            locked={locked}
            loading={loading}
            schema={schema}
            choice={choice}
            onSelectEngine={setSelected}
            editorRef={editorRef}
            onApplied={setSeed}
          />
        </Stack>
      )}
    </Box>
  );
}
