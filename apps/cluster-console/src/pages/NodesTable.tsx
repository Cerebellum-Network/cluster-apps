import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { LinearProgress } from '@mui/material';

import { QuotaBar } from '~/components/charts';
import { color, Facts, hairline, Meter, Mono, NARROW, text, UpStatus, type Column } from '~/components/ui';
import { ago, bytes, percent, shortKey } from '~/format';
import { EngineLog } from '~/modelControl/EngineLog';
import { failed, ModelError } from '~/modelControl/ModelError';
import { InstanceActions } from '~/modelControl/InstanceActions';
import { LoadModelButton } from '~/modelControl/LoadModelButton';
import { settingsUrl } from '~/modelControl/location';
import { stuckMinutes, stuckWords } from '~/modelControl/progress';
import { useNow } from '~/modelControl/useNow';

import { shortCards } from './gpuPool';
import {
  gpuName,
  gpuUse,
  instanceBar,
  instanceLine,
  instanceState,
  modelControls,
  type GpuRow,
  type Instance,
  type NodeRow,
} from './inferenceNodes';

export const Quiet = ({ children }: { children: ReactNode }) => <Typography sx={text.caption}>{children}</Typography>;

/** What a table of nodes shows differently per row: the Provider, Status, instances and GPU-use cells. Each defaults to the inference node's own. */
export interface NodeColumnCells<T> {
  node: (t: T) => NodeRow;
  /** Under the node's name and cards. */
  nodeExtra?: (t: T) => ReactNode;
  provider?: (t: T) => ReactNode;
  status?: (t: T) => ReactNode;
  instances?: (t: T, open: boolean) => ReactNode;
  gpuUse?: (t: T) => ReactNode;
}

/** The columns of the Inference nodes table: node, provider, status, model instances, GPU use. */
export function nodeColumns<T>(c: NodeColumnCells<T>): Column<T>[] {
  return [
    {
      label: 'Node',
      render: (t) => (
        <Box>
          <NodeName r={c.node(t)} />
          {c.nodeExtra && <Box sx={{ marginTop: '3px' }}>{c.nodeExtra(t)}</Box>}
        </Box>
      ),
    },
    {
      label: 'Provider',
      wideOnly: true,
      render: (t) =>
        c.provider ? (
          c.provider(t)
        ) : (
          <Typography sx={{ fontSize: 13 }}>{c.node(t).provider ?? <Quiet>Not reported</Quiet>}</Typography>
        ),
    },
    { label: 'Status', render: (t) => (c.status ? c.status(t) : <UpStatus up={c.node(t).up} />) },
    {
      label: 'Model instances',
      width: 240,
      render: (t, open) => (c.instances ? c.instances(t, open) : <Instances r={c.node(t)} open={open} />),
    },
    {
      label: 'GPU use',
      wideOnly: true,
      width: 130,
      render: (t) => (c.gpuUse ? c.gpuUse(t) : <GpuUse r={c.node(t)} />),
    },
  ];
}

export function NodeName({ r }: { r: NodeRow }) {
  const cards = r.cards ? shortCards(r.cards) : r.remote ? 'No GPU' : 'No GPU reported';
  return (
    <Box>
      <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.name}</Typography>
      <Typography sx={{ ...text.caption, whiteSpace: 'nowrap' }}>
        {r.sub && <Mono title={r.sub}>{shortKey(r.sub, 8, 6)}</Mono>}
        {r.sub && ' · '}
        {cards}
      </Typography>
      {r.provider && (
        <Typography sx={{ ...text.caption, display: 'none', [NARROW]: { display: 'block' } }}>{r.provider}</Typography>
      )}
    </Box>
  );
}

/** What an instance's state line adds under it while it loads: the engine's bar and, when it has been silent for minutes, a warning. */
function LoadNote({ i, now }: { i: Instance; now: number }) {
  const bar = instanceBar(i);
  const stuck = i.stale ? null : stuckMinutes(i.load, now);
  return (
    <>
      {bar !== null && (
        <LinearProgress
          variant="determinate"
          value={bar}
          aria-label={`${i.name} engine progress`}
          sx={{ marginTop: '4px', height: 5, borderRadius: 3, maxWidth: 180 }}
        />
      )}
      {stuck !== null && (
        <Typography role="status" sx={{ ...text.caption, color: color.warning }}>
          {stuckWords(stuck)}
        </Typography>
      )}
    </>
  );
}

/**
 * Each model on the node with its state and the GPUs it holds. An open row
 * lists them in its detail (with Settings and Unload for a manager), so this
 * cell then steps aside. `readOnly` (the provider's view) never links to the
 * model's settings.
 */
export function Instances({ r, open, readOnly }: { r: NodeRow; open: boolean; readOnly?: boolean }) {
  const controls = modelControls(r).show;
  const loading = r.instances.some((i) => i.load.phase === 'loading' && !i.stale);
  const now = useNow(loading);
  if (open && controls) return null;
  if (r.instances.length === 0) return <Quiet>No model</Quiet>;
  return (
    <Stack spacing={0.5}>
      {r.instances.map((i) => {
        const line = instanceLine(i, !r.remote);
        return (
          <Box key={i.key} sx={{ overflowWrap: 'break-word', opacity: i.stale === 'stopped' ? 0.55 : 1 }}>
            {controls && !readOnly ? (
              <Typography
                component={Link}
                to={settingsUrl(r.key, i)}
                onClick={(e: MouseEvent) => e.stopPropagation()}
                sx={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: color.primary,
                  textDecoration: 'none',
                  '&:hover': { textDecoration: 'underline' },
                }}
              >
                {line.name}
              </Typography>
            ) : (
              <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
                {line.name}
              </Typography>
            )}
            <Typography component="span" sx={text.caption}>
              {' '}
              · {line.state}
            </Typography>
            {line.gpus && <Typography sx={text.caption}>{line.gpus}</Typography>}
            <LoadNote i={i} now={now} />
            {!i.stale && <ModelError p={i.load} />}
          </Box>
        );
      })}
    </Stack>
  );
}

/** A bar for mean GPU use and under it "39% · 496/1,128 GB"; "—" for a host with no GPU. */
export function GpuUse({ r }: { r: NodeRow }) {
  if (r.gpus.length === 0) return r.remote ? <>—</> : <Quiet>No reading</Quiet>;
  const use = gpuUse(r.gpus);
  if (!use) return <Quiet>No reading</Quiet>;
  return (
    <Stack spacing="5px" sx={{ minWidth: 112 }}>
      <Meter value={use.share} max={1} label="GPU utilisation" plain />
      <Typography sx={{ ...text.caption, whiteSpace: 'nowrap' }}>{use.text}</Typography>
    </Stack>
  );
}

/** An opened node: one card per GPU, then when it was last read. */
export function NodeDetail({ r, onChanged, readOnly }: { r: NodeRow; onChanged?: () => void; readOnly?: boolean }) {
  return (
    <Stack spacing={1.5}>
      <ModelControl r={r} onChanged={onChanged} readOnly={readOnly} />
      {r.gpus.length > 0 ? (
        <Box
          sx={{
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
          }}
        >
          {r.gpus.map((g) => (
            <GpuCard key={g.id} g={g} />
          ))}
        </Box>
      ) : (
        <Typography sx={text.secondary}>
          {r.remote ? 'No GPU: this node passes requests on to a remote API.' : 'This node reports no GPU.'}
        </Typography>
      )}
      <Facts
        items={[
          ['Last reading', ago(r.lastSeen)],
          ['Version', r.version ?? '—'],
        ]}
      />
    </Stack>
  );
}

/**
 * The node's model instances with Settings and Unload each, and Load a model;
 * not for a host with no GPU. `readOnly` (the provider's view) lists the
 * instances with their state and none of the buttons: model control is the
 * manager's.
 */
function ModelControl({ r, onChanged, readOnly }: { r: NodeRow; onChanged?: () => void; readOnly?: boolean }) {
  const { show, offline } = modelControls(r);
  const loading = r.instances.some((i) => i.load.phase === 'loading' && !i.stale);
  const now = useNow(loading);
  if (!show) return null;
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ paddingBottom: '6px' }}>
        <Typography sx={text.label}>Model instances</Typography>
        {!readOnly && <LoadModelButton nodeId={r.key} offline={offline} onLoaded={() => onChanged?.()} />}
      </Stack>
      {r.instances.length === 0 ? (
        <Typography sx={text.secondary}>No model on this node.</Typography>
      ) : (
        r.instances.map((i) => {
          const line = instanceLine(i, true);
          return (
            <Stack
              key={i.key}
              direction="row"
              justifyContent="space-between"
              alignItems="flex-start"
              sx={{ padding: '6px 0', borderTop: `1px solid ${color.grid}`, opacity: i.stale === 'stopped' ? 0.55 : 1 }}
            >
              <Box minWidth={0} flex={1}>
                <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
                  {line.name}
                </Typography>
                <Typography component="span" sx={text.caption}>
                  {' '}
                  · {line.state}
                  {line.gpus ? ` · ${line.gpus}` : ''}
                </Typography>
                <LoadNote i={i} now={now} />
                {!i.stale && <ModelError p={i.load} />}
                {!i.stale && (i.load.phase === 'loading' || failed({ status: i.status, ...i.load })) && (
                  <EngineLog p={i.load} />
                )}
              </Box>
              {!readOnly && !i.stale && (
                <InstanceActions
                  nodeId={r.key}
                  model={{ bucket: i.bucket, name: i.name, version: i.version, status: i.status }}
                  deviceIds={i.gpuIds}
                  offline={offline}
                  onChanged={onChanged}
                />
              )}
            </Stack>
          );
        })
      )}
    </Box>
  );
}

function GpuCard({ g }: { g: GpuRow }) {
  const holders =
    g.holders === null
      ? null
      : g.holders.map((h) => `${h.ambiguous ? `${h.name} ${h.version}` : h.name} · ${instanceState(h)}`);
  return (
    <Box sx={{ border: hairline, borderRadius: '10px', padding: '10px 12px', backgroundColor: color.surface }}>
      <Stack direction="row" justifyContent="space-between" alignItems="baseline">
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{gpuName(g.id)}</Typography>
        <Typography sx={text.caption}>{g.card ?? 'Card not reported'}</Typography>
      </Stack>
      <Box sx={{ margin: '8px 0' }}>
        {g.usedBytes !== null && g.totalBytes !== null ? (
          <QuotaBar
            total={g.totalBytes}
            quota={null}
            used={g.usedBytes}
            format={bytes}
            noQuota
            totalLabel="of GPU memory"
          />
        ) : (
          <Quiet>No memory reading</Quiet>
        )}
      </Box>
      <Typography sx={{ fontSize: 13 }}>
        {holders === null ? (
          <Quiet>Not reported what it holds</Quiet>
        ) : holders.length === 0 ? (
          'Free'
        ) : (
          holders.join(', ')
        )}
      </Typography>
      <Typography sx={text.caption}>
        {g.utilization !== null ? `${percent(g.utilization, 1)} utilised` : 'No utilisation reading'}
      </Typography>
      {g.uuid && <Mono title={g.uuid}>{g.uuid}</Mono>}
    </Box>
  );
}
