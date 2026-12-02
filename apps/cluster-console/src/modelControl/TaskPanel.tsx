import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, LinearProgress } from '@mui/material';

import type { LastWorking, LoadProgress, ModelTask } from '~/api/modelControl';
import { color, Facts, Mono, Panel, Pill } from '~/components/ui';

import { ErrorNote } from './ConfirmDialog';
import { flatten, formatDevices, showValue } from './overrides';
import { ApiError } from '~/api/client';
import { EngineLog } from './EngineLog';
import { loadSteps, logTail, pickProgress, type LoadStep } from './progress';
import { canRevert, elapsed, phaseOf } from './task';
import type { TaskState } from './useTask';

function Step({
  label,
  state,
  children,
}: {
  label: string;
  state: 'done' | 'current' | 'todo';
  children?: React.ReactNode;
}) {
  const tone = state === 'done' ? color.success : state === 'current' ? color.primary : color.border;
  return (
    <Box sx={{ display: 'flex', gap: 1.5, paddingBottom: 1.5 }}>
      <Box
        aria-hidden
        sx={{
          marginTop: '6px',
          width: 10,
          height: 10,
          borderRadius: '50%',
          flexShrink: 0,
          backgroundColor: tone,
          ...(state === 'current' && { animation: 'mcpulse 1.4s ease-in-out infinite' }),
          '@keyframes mcpulse': { '50%': { opacity: 0.35 } },
        }}
      />
      <Box flex={1} minWidth={0}>
        <Typography sx={{ fontSize: 14, fontWeight: 600, color: state === 'todo' ? color.textTertiary : color.text }}>
          {label}
        </Typography>
        {children}
      </Box>
    </Box>
  );
}

/** Downloading weights, Loading engine, Ready: one cell each, the current one tinted. */
export function StepsStrip({ steps }: { steps: LoadStep[] }) {
  return (
    <Box
      component="ol"
      aria-label="Load steps"
      sx={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))' },
        border: `1px solid ${color.border}`,
        borderRadius: '12px',
        overflow: 'hidden',
      }}
    >
      {steps.map((st, i) => (
        <Box
          component="li"
          key={st.key}
          aria-current={st.state === 'current' ? 'step' : undefined}
          sx={{
            padding: '14px 16px',
            minWidth: 0,
            borderLeft: { md: i === 0 ? 0 : `1px solid ${color.border}` },
            borderTop: { xs: i === 0 ? 0 : `1px solid ${color.border}`, md: 0 },
            backgroundColor: st.state === 'current' ? color.primaryTint : undefined,
          }}
        >
          <Typography
            sx={{
              fontSize: 13,
              fontWeight: 600,
              color: st.state === 'todo' ? color.textTertiary : color.text,
              display: 'flex',
              gap: 0.75,
              alignItems: 'center',
            }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                flexShrink: 0,
                backgroundColor:
                  st.state === 'done' ? color.success : st.state === 'current' ? color.primary : color.border,
                ...(st.state === 'current' && { animation: 'mcpulse 1.4s ease-in-out infinite' }),
                '@keyframes mcpulse': { '50%': { opacity: 0.35 } },
              }}
            />
            {st.label}
            {st.state === 'done' ? ' ✓' : ''}
          </Typography>
          {st.detail && (
            <Typography sx={{ fontSize: 12.5, lineHeight: '18px', color: color.textSecondary, marginTop: '4px' }}>
              {st.detail}
            </Typography>
          )}
          {st.percent !== null && (
            <LinearProgress
              variant="determinate"
              value={st.percent}
              aria-label={st.key === 'download' ? 'Download progress' : 'Engine progress'}
              sx={{ marginTop: 1, height: 8, borderRadius: 4 }}
            />
          )}
          {st.warning && (
            <Typography
              role="status"
              sx={{ fontSize: 12.5, lineHeight: '18px', color: color.warning, marginTop: '6px' }}
            >
              {st.warning}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}

/** The settings a task applied, one line each. */
function appliedFacts(task: ModelTask): [string, React.ReactNode][] {
  const rows: [string, React.ReactNode][] = [
    [
      'GPUs',
      task.device_ids ? `${formatDevices(task.device_ids)} · tensor parallel ${task.device_ids.length}` : 'Unchanged',
    ],
  ];
  const flat = flatten(task.overrides ?? {});
  for (const [k, v] of Object.entries(flat)) rows.push([k, showValue(v)]);
  if (!task.overrides) rows.push(['Settings', 'Unchanged']);
  return rows;
}

/**
 * Progress of a load or reload, then its result on the same screen. The
 * node reports a phase (downloading, loading, ready), the steps strip shows it;
 * a node that does not leaves the elapsed time. `progress` is the model's own
 * report, used when the task carries none.
 */
export function TaskPanel({
  state,
  lastWorking,
  onRevert,
  reverting,
  revertError,
  onEdit,
  editLabel = 'Edit settings',
  progress,
}: {
  state: TaskState;
  lastWorking?: LastWorking | null;
  onRevert?: () => void;
  reverting?: boolean;
  revertError?: { title: string; detail?: string } | null;
  onEdit?: () => void;
  editLabel?: string;
  progress?: LoadProgress | null;
}) {
  const { task, error, now } = state;
  if (!task) return null;
  const phase = phaseOf(task);
  const what = task.operation === 'load' ? 'Load' : 'Reload';
  const since = elapsed(task.started_at, now);
  const load = pickProgress(task, progress);
  const steps = loadSteps(load, now);
  const tail = logTail(task);

  if (phase === 'working') {
    return (
      <Panel
        title={`${what} in progress`}
        subtitle={
          task.operation === 'reload'
            ? 'The model is out of service until the new settings are ready.'
            : 'Weights download first when they are new to the node.'
        }
        actions={<Pill tone="primary">{task.operation === 'reload' ? 'Reloading' : 'Loading'}</Pill>}
      >
        {steps ? (
          <>
            <StepsStrip steps={steps} />
            <Typography sx={{ fontSize: 12.5, color: color.textSecondary, marginTop: 1 }}>
              Started {since} ago.
            </Typography>
            <EngineLog p={load} />
          </>
        ) : (
          <>
            <Step
              label={task.operation === 'reload' ? 'Unloading, then loading with the new settings' : 'Loading'}
              state="current"
            >
              <LinearProgress
                sx={{ margin: '8px 0 4px', height: 6, borderRadius: 3 }}
                aria-label="Waiting for the node"
              />
              <Typography sx={{ fontSize: 12.5, color: color.textSecondary }}>
                Started {since} ago. The node reports when the model is ready or failed.
              </Typography>
            </Step>
            <Step label="Ready" state="todo">
              <Typography sx={{ fontSize: 12.5, color: color.textTertiary }}>
                Waits for the engine to accept requests.
              </Typography>
            </Step>
          </>
        )}
        {error && (
          <Typography sx={{ fontSize: 12.5, color: color.warning }}>
            {error instanceof ApiError && error.status === 404
              ? 'The resource manager no longer knows this task (it restarted). Read the model’s state again.'
              : `Couldn’t read the task just now: ${error.message}. Trying again.`}
          </Typography>
        )}
      </Panel>
    );
  }

  if (phase === 'ready') {
    return (
      <Panel
        title={`${what} finished`}
        subtitle={`Ran ${since} before the node reported ready.`}
        actions={<Pill tone="success">Ready</Pill>}
      >
        <Facts items={appliedFacts(task)} />
      </Panel>
    );
  }

  const revertable = canRevert(task, lastWorking);
  return (
    <Panel
      title={`${what} failed`}
      subtitle={phase === 'rolled_back' ? undefined : 'Nothing may be serving: the model could be unloaded.'}
      actions={
        <Pill tone={phase === 'rolled_back' ? 'warning' : 'danger'}>
          {phase === 'rolled_back' ? 'Rolled back' : 'Error'}
        </Pill>
      }
    >
      {phase === 'rolled_back' && (
        <Box sx={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: color.warningTint, marginBottom: 1.5 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, color: color.warning }}>
            Rolled back automatically
          </Typography>
          <Typography sx={{ fontSize: 12.5, color: '#7A3A10' }}>
            The new settings did not come up, so the resource manager put the previous ones back. The model is serving
            as before.
          </Typography>
        </Box>
      )}
      <Typography sx={{ ...{ fontSize: 12, fontWeight: 600, color: color.textSecondary }, marginBottom: '6px' }}>
        Error from the node
      </Typography>
      <Box
        component="pre"
        tabIndex={0}
        sx={{
          margin: 0,
          padding: '12px 14px',
          borderRadius: '10px',
          backgroundColor: color.codeBg,
          color: color.codeText,
          fontSize: 12,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          maxHeight: 220,
          overflow: 'auto',
        }}
      >
        {task.error || 'The node gave no reason.'}
      </Box>
      {tail && (
        <>
          <Typography sx={{ fontSize: 12, fontWeight: 600, color: color.textSecondary, margin: '12px 0 6px' }}>
            Engine log, last lines
          </Typography>
          <Box
            component="pre"
            tabIndex={0}
            aria-label="Engine log, last lines"
            sx={{
              margin: 0,
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: color.codeBg,
              color: color.codeText,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12,
              lineHeight: '18px',
              whiteSpace: 'pre',
              maxHeight: 220,
              overflow: 'auto',
            }}
          >
            {tail}
          </Box>
        </>
      )}
      <Stack direction="row" gap={1} flexWrap="wrap" sx={{ marginTop: 2 }}>
        {revertable && onRevert && (
          <Button variant="contained" onClick={onRevert} disabled={reverting}>
            Revert to last working settings
          </Button>
        )}
        {onEdit && (
          <Button variant="outlined" color="secondary" onClick={onEdit} disabled={reverting}>
            {editLabel}
          </Button>
        )}
      </Stack>
      {revertable && lastWorking && (
        <Typography sx={{ fontSize: 12.5, color: color.textSecondary, marginTop: 1 }}>
          Last working: GPU {formatDevices(lastWorking.device_ids)}
          {lastWorking.overrides && Object.keys(lastWorking.overrides).length > 0 && (
            <>
              {' · '}
              <Mono>{JSON.stringify(lastWorking.overrides)}</Mono>
            </>
          )}
        </Typography>
      )}
      {!revertable && phase === 'failed' && (
        <Typography sx={{ fontSize: 12.5, color: color.textSecondary, marginTop: 1 }}>
          No earlier working settings are recorded for this model (the resource manager forgets them when it restarts).
        </Typography>
      )}
      {revertError && <ErrorNote error={revertError} />}
    </Panel>
  );
}
