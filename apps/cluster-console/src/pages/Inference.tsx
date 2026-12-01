import { useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { CloudHost } from '~/api/cloud';
import type { FleetView, InferenceHistory } from '~/api/metricsTypes';
import type { DACView, InferenceView, ModelOnNode, NodesView } from '~/api/types';
import { QuotaBar, SERIES, TimeChart } from '~/components/charts';
import { useFilters } from '~/components/Filters';
import {
  color,
  CouldNotRead,
  Facts,
  Figure,
  Figures,
  hairline,
  Loading,
  Meter,
  Mono,
  NotYet,
  PageHeader,
  Panel,
  RowsTable,
  Status,
  text,
} from '~/components/ui';
import { ago, bytes, compact, num, percent, plural, shortKey } from '~/format';
import { useView } from '~/hooks/useView';
import { AddHostButton } from '~/cloud/AddHostButton';
import { Dim, HostActions, HostNoticeToast, ProviderCell, StatusCell, isStoppedRow } from '~/cloud/HostCells';
import { hostAddress, hostErrorLines, mergeHosts, minutesWords, money, preloadWords } from '~/cloud/hosts';
import { useCloud } from '~/cloud/useCloud';
import { InstanceActions } from '~/modelControl/InstanceActions';
import { LoadModelButton } from '~/modelControl/LoadModelButton';
import { nodeFromSearch, settingsUrl } from '~/modelControl/location';

import { capacityByCard, poolCapacity, poolHosts, type CardCapacity } from './gpuPool';
import {
  gpuName,
  instanceLine,
  instanceState,
  meanUtilisation,
  modelControls,
  nodeRows,
  rowToOpen,
  stateWords,
  vramTotals,
  type GpuRow,
  type NodeRow,
} from './inferenceNodes';
import { aligned, joinModels, lastKnown, missingLine, nowLoad, peakOf, sumKnown, type ModelRow } from './serviceMath';

const DEFAULT_DAYS = 7;

/**
 * Inference, laid out like Storage: the cluster first (requests at once now,
 * the peak, refusals, GPU units, GPUs holding a model), the chart, then the
 * inference nodes (cards, models and the GPUs they hold; a row opens on its
 * GPUs), then one row per model that opens on the nodes serving it.
 */
export function Inference() {
  const f = useFilters(['days']);
  const days = f.values.days === '30' ? 30 : DEFAULT_DAYS;
  const iv = useView<InferenceView>('/inference', undefined, 30_000);
  const hv = useView<InferenceHistory>('/inference/history', { days }, 300_000);
  const dv = useView<DACView>('/dac', { hours: 24 }, 300_000);
  const fv = useView<FleetView>('/fleet', undefined, 60_000);
  const nv = useView<NodesView>('/nodes', undefined, 30_000);
  const openNode = nodeFromSearch(useLocation().search);
  const hist = useHeld(hv.data);
  const now = iv.data;
  const n = hist?.days ?? days;

  const load = now ? nowLoad(now.models) : null;
  const peak = hist ? peakOf(hist.total.peak_in_flight) : null;
  const capacityOnPeak = peak ? (hist?.total.capacity.find((p) => p.t === peak.t)?.v ?? null) : null;
  const refusedFull = hist ? sumKnown(hist.total.refused_model_full.map((p) => p.v)) : null;
  const refusedLimit = hist ? sumKnown(hist.total.refused_customer_limit.map((p) => p.v)) : null;
  const gpuUnits = hist ? sumKnown(hist.total.gpu_units.map((p) => p.v)) : null;
  const chart = useMemo(() => (hist ? aligned([hist.total.peak_in_flight, hist.total.capacity]) : null), [hist]);
  const rows = useMemo(() => joinModels(now?.models ?? null, hist?.models ?? null), [now, hist]);
  const hosts = useMemo(() => (nv.data ? poolHosts(nv.data.items) : null), [nv.data]);
  const pool = useMemo(() => (hosts ? poolCapacity(hosts) : null), [hosts]);
  const cards = useMemo(() => (hosts ? capacityByCard(hosts) : []), [hosts]);
  const cloud = useCloud();
  const nodes = useMemo(
    () =>
      nv.data || fv.data ? mergeHosts(nodeRows(nv.data?.items ?? [], fv.data?.inference ?? []), cloud.hosts) : null,
    [nv.data, fv.data, cloud.hosts],
  );

  // A load, reload or unload changed what the nodes report: read it again, and the usage figures that follow it.
  const refreshNodes = () => {
    nv.refresh();
    fv.refresh();
    iv.refresh();
  };
  // A host was started, extended or stopped: read the hosts, and the nodes that follow them.
  const refreshHosts = () => {
    cloud.refresh();
    refreshNodes();
  };

  const stale = hv.loading && hist !== hv.data;
  const missing = missingLine([now?.missing, hist?.missing, fv.data?.missing, nv.data?.missing]);
  const settled = (now || iv.error) && (hist || hv.error);

  return (
    <>
      <PageHeader
        title="Inference"
        subtitle="Whether the models keep up: requests at once against capacity, refusals and GPU units served, then each inference node and model."
        updatedAt={iv.updatedAt ?? hv.updatedAt}
        onRefresh={() => [iv, hv, dv, fv, nv, cloud].forEach((x) => x.refresh())}
        refreshing={iv.loading || hv.loading}
        actions={
          <PeriodToggle
            days={days}
            options={[7, 30]}
            onChange={(d) => f.set('days', d === DEFAULT_DAYS ? '' : `${d}`)}
          />
        }
      />
      {!settled && <Loading />}
      {settled && (
        <Stack spacing={2} sx={{ opacity: stale ? 0.6 : 1 }}>
          {iv.error && !now && <CouldNotRead error={iv.error} what="the models now" />}
          {hv.error && !hist && <CouldNotRead error={hv.error} what="inference history" />}
          {dv.error && !dv.data && <CouldNotRead error={dv.error} what="GPU units verified by DAC" />}
          {missing && <CouldNotRead error={missing} what="some inference readings" />}

          <Figures columns={5}>
            <Figure
              label="Requests at once, now"
              value={load ? `${num(load.inFlight, 0)} of ${num(load.capacity, 0)}` : '—'}
              sub={
                load
                  ? load.capacity > 0
                    ? 'in flight of capacity, all models together'
                    : 'No model has capacity now.'
                  : undefined
              }
            >
              {load && load.capacity > 0 && (
                <Meter value={load.inFlight} max={load.capacity} label="Requests in flight of capacity, all models" />
              )}
            </Figure>
            <Figure
              label={`Peak, ${n} days`}
              value={peak ? num(peak.v, 0) : '—'}
              sub={
                peak
                  ? `requests at once on ${utcDay(peak.t)}${capacityOnPeak !== null ? `, of ${num(capacityOnPeak, 0)} capacity` : ''}`
                  : hist
                    ? 'No reading in this period.'
                    : undefined
              }
            />
            <Figure
              label={`Refused, ${n} days`}
              value={num(sumKnown([refusedFull, refusedLimit]), 0)}
              sub={hist ? `${num(refusedFull, 0)} model full · ${num(refusedLimit, 0)} customer at limit` : undefined}
            />
            <Figure
              label={`GPU units served, ${n} days`}
              value={units(gpuUnits)}
              sub={`as the gateway counts them · DAC verified ${dv.data ? units(dv.data.consumed.gpu_units) : dv.loading ? '…' : '—'} in its own units, last 24 h`}
            />
            <PoolFigure pool={pool} cards={cards} read={!!nv.data} />
          </Figures>

          <Panel
            title="All models, requests at once, daily peak"
            subtitle="The most requests in flight at once each day across all models, against the capacity reported that day."
          >
            {hist && chart ? (
              <TimeChart
                starts={chart.starts}
                stepMs={(hist.step_s || 86_400) * 1000}
                series={[
                  {
                    key: 'peak',
                    label: 'Daily peak',
                    color: SERIES.billed,
                    values: chart.values[0],
                    total: peak ? `highest ${num(peak.v, 0)}` : '—',
                  },
                  {
                    key: 'capacity',
                    label: 'Capacity',
                    color: SERIES.measured,
                    values: chart.values[1],
                    total: `latest ${num(
                      lastKnown(hist.total.capacity, (p) => p.v),
                      0,
                    )}`,
                  },
                ]}
                format={(v) => num(v, 0)}
                axis={(v) => compact(v)}
                label={`Daily peak of requests in flight at once, all models, and capacity, last ${n} days`}
                height={220}
                tableLabel="Day"
              />
            ) : (
              <Typography sx={text.secondary}>No inference history to show.</Typography>
            )}
          </Panel>

          <Panel
            flush
            actions={
              cloud.config && (
                <AddHostButton
                  config={cloud.config}
                  onStarted={refreshHosts}
                  open={cloud.addOpen}
                  onOpenChange={cloud.setAddOpen}
                />
              )
            }
            title="Inference nodes"
            subtitle="Each host with its GPU cards, the models it runs and the GPUs they hold. A loaded model holds its GPUs even when idle. Open a node for its GPUs."
          >
            {hostErrorLines(cloud.hostErrors, cloud.config?.providers).map((line) => (
              <Typography key={line} role="status" sx={{ fontSize: 12.5, color: color.warning, padding: '8px 22px 0' }}>
                {line}
              </Typography>
            ))}
            {nv.error && fv.error && !nodes?.length ? (
              <Box sx={{ padding: '16px 22px' }}>
                <CouldNotRead error={nv.error} what="the inference nodes" />
              </Box>
            ) : !nodes ? (
              <Loading />
            ) : (
              <RowsTable
                rows={nodes}
                rowKey={(r) => r.key}
                empty="No node reports an inference module."
                columns={[
                  {
                    label: 'Node',
                    width: 280,
                    render: (r) => (
                      <Dim on={isStoppedRow(r)}>
                        <NodeName r={r} />
                      </Dim>
                    ),
                  },
                  {
                    label: 'Provider',
                    render: (r) => (
                      <Dim on={isStoppedRow(r)}>
                        <ProviderCell r={r} cloud={cloud} />
                      </Dim>
                    ),
                  },
                  {
                    label: 'GPU cards',
                    render: (r) => (
                      <Dim on={isStoppedRow(r)}>
                        {r.cards ? (
                          <Box sx={{ whiteSpace: r.cloud ? 'nowrap' : undefined }}>{r.cards}</Box>
                        ) : r.remote ? (
                          <Quiet>No GPU · remote API</Quiet>
                        ) : (
                          <Quiet>No GPU reported</Quiet>
                        )}
                      </Dim>
                    ),
                  },
                  { label: 'Status', render: (r) => <StatusCell r={r} cloud={cloud} /> },
                  {
                    label: 'Model instances',
                    width: 260,
                    render: (r, open) => (
                      <Dim on={isStoppedRow(r)}>
                        <Instances r={r} open={open} />
                      </Dim>
                    ),
                  },
                  {
                    label: 'GPU utilisation',
                    render: (r) => (
                      <Dim on={isStoppedRow(r)}>{isStoppedRow(r) ? <Quiet>—</Quiet> : <Utilisation r={r} />}</Dim>
                    ),
                  },
                  {
                    label: 'VRAM',
                    width: 300,
                    render: (r) => (
                      <Dim on={isStoppedRow(r)}>{isStoppedRow(r) ? <Quiet>—</Quiet> : <Vram gpus={r.gpus} />}</Dim>
                    ),
                  },
                  {
                    label: (
                      <Box component="span" sx={VISUALLY_HIDDEN}>
                        Actions
                      </Box>
                    ),
                    width: 124,
                    render: (r) => <HostActions r={r} cloud={cloud} onChanged={refreshHosts} />,
                  },
                ]}
                openKey={rowToOpen(nodes, openNode)}
                detail={(r) =>
                  r.cloud?.status === 'stopped' && r.pending ? (
                    <StoppedHost h={r.cloud} />
                  ) : r.pending && r.cloud ? (
                    <PendingHost h={r.cloud} />
                  ) : (
                    <NodeDetail r={r} onChanged={refreshNodes} />
                  )
                }
              />
            )}
          </Panel>

          <Panel flush title="Models" subtitle="Open a model for the nodes serving it.">
            <RowsTable
              rows={rows}
              rowKey={(r) => r.name}
              empty="No node lists a model, and no model served in this period."
              columns={[
                {
                  label: 'Model',
                  render: (r) => (
                    <Box>
                      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{r.name}</Typography>
                      {r.versions.length > 0 && <Typography sx={text.caption}>{r.versions.join(', ')}</Typography>}
                    </Box>
                  ),
                },
                { label: 'Nodes ready', render: (r) => readyLine(r.nodes) },
                { label: 'Capacity at once', align: 'right', render: (r) => num(r.ceiling, 0) },
                { label: 'In flight now', align: 'right', render: (r) => num(r.inFlight, 0) },
                { label: `Peak, ${n} days`, align: 'right', render: (r) => num(r.history?.peak_in_flight, 0) },
                {
                  label: (
                    <Box>
                      Refused
                      <Box component="span" sx={{ display: 'block', fontWeight: 400 }}>
                        model full · customer at limit
                      </Box>
                    </Box>
                  ),
                  align: 'right',
                  render: (r) =>
                    r.history
                      ? `${num(r.history.refused_model_full, 0)} · ${num(r.history.refused_customer_limit, 0)}`
                      : '—',
                },
                { label: `GPU units, ${n} days`, align: 'right', render: (r) => units(r.history?.gpu_units) },
                { label: 'Load', width: 150, render: (r) => <Load r={r} /> },
              ]}
              detail={(r) => <ModelNodes nodes={r.nodes} />}
            />
          </Panel>

          <Stack spacing={0.75}>
            <NotYet why="The console reads each day’s peak, not how long a model stayed at its limit.">
              time at capacity.
            </NotYet>
            <NotYet why="Which customers reached their own limit comes from the inference gateway’s per-customer metrics, which the console doesn’t read yet.">
              customers at their limit.
            </NotYet>
          </Stack>
        </Stack>
      )}
      <HostNoticeToast cloud={cloud} onChanged={refreshHosts} />
    </>
  );
}

/** GPU units: two decimals under 10, then compact. */
function units(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return Math.abs(v) < 10 ? num(v, 2) : compact(v);
}

/** A UTC day (the history's days are UTC) as `Nov 21`. */
const utcDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function readyLine(nodes: ModelOnNode[] | null): string {
  if (nodes === null) return '—';
  if (nodes.length === 0) return 'None now';
  return `${nodes.filter((x) => x.status === 'ready').length} ready of ${plural(nodes.length, 'node')}`;
}

function Load({ r }: { r: ModelRow }) {
  if (r.ceiling === null || r.inFlight === null) return <>—</>;
  if (r.ceiling === 0) return <Typography sx={text.caption}>No capacity</Typography>;
  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <Box sx={{ flex: 1, minWidth: 60 }}>
        <Meter value={r.inFlight} max={r.ceiling} label={`${r.name}: in flight of capacity`} />
      </Box>
      <Typography sx={{ fontSize: 12.5, width: 36, textAlign: 'right' }}>{percent(r.inFlight, r.ceiling)}</Typography>
    </Stack>
  );
}

const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

const NODE_GRID = {
  display: 'grid',
  gridTemplateColumns: 'minmax(180px, 2fr) repeat(3, minmax(90px, 1fr))',
  columnGap: 2,
};

/** The nodes serving one model: host, state, in flight and limit. */
function ModelNodes({ nodes }: { nodes: ModelOnNode[] | null }) {
  if (nodes === null) return <Typography sx={text.secondary}>The nodes could not be read.</Typography>;
  if (nodes.length === 0) return <Typography sx={text.secondary}>No node lists this model now.</Typography>;
  return (
    <Box sx={{ maxWidth: 720 }}>
      <Box sx={{ ...NODE_GRID, paddingBottom: '6px', borderBottom: hairline }}>
        <Typography sx={text.label}>Node</Typography>
        <Typography sx={text.label}>Status</Typography>
        <Typography sx={{ ...text.label, textAlign: 'right' }}>In flight</Typography>
        <Typography sx={{ ...text.label, textAlign: 'right' }}>Limit</Typography>
      </Box>
      {nodes.map((x) => (
        <Box
          key={x.node}
          sx={{ ...NODE_GRID, alignItems: 'center', padding: '6px 0', borderBottom: `1px solid ${color.grid}` }}
        >
          <Box minWidth={0}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{x.host || shortKey(x.node)}</Typography>
            {x.host && x.node !== x.host && <Mono title={x.node}>{shortKey(x.node, 8, 6)}</Mono>}
          </Box>
          <NodeState x={x} />
          <Typography sx={{ fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {num(x.in_flight, 0)}
          </Typography>
          <Typography sx={{ fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {num(x.ceiling, 0)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function NodeState({ x }: { x: ModelOnNode }) {
  if (!x.healthy) return <Status tone="danger">Not healthy</Status>;
  if (x.status === 'ready') return <Status tone="success">Ready</Status>;
  return <Status tone="neutral">{stateWords(x.status)}</Status>;
}

function PeriodToggle({
  days,
  options,
  onChange,
}: {
  days: number;
  options: number[];
  onChange: (days: number) => void;
}) {
  return (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={`${days}`}
      onChange={(_, v: string | null) => v && onChange(Number(v))}
      aria-label="Period"
    >
      {options.map((d) => (
        <ToggleButton key={d} value={`${d}`}>
          {d} days
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** The last data a view returned, kept on screen while another period is read. */
function useHeld<T>(data: T | null): T | null {
  const last = useRef<T | null>(null);
  if (data) last.current = data;
  return data ?? last.current;
}

const Quiet = ({ children }: { children: ReactNode }) => <Typography sx={text.caption}>{children}</Typography>;

/** GPUs holding a model against free, across the pool, then per card. */
function PoolFigure({
  pool,
  cards,
  read,
}: {
  pool: ReturnType<typeof poolCapacity> | null;
  cards: CardCapacity[];
  read: boolean;
}) {
  if (!pool) return <Figure label="GPUs holding a model" value="—" sub={read ? undefined : 'Not read yet.'} />;
  const known = pool.holding + pool.free;
  const unknown = pool.unknown > 0 ? `${num(pool.unknown, 0)} not reported` : '';
  const sub =
    pool.total === 0
      ? 'No host reports a GPU.'
      : [
          known > 0 ? `${num(pool.free, 0)} free` : '',
          unknown,
          cards.map((c) => `${c.card ?? 'Unnamed card'} ${cardHolding(c)}`).join(' · '),
        ]
          .filter(Boolean)
          .join(' · ');
  return (
    <Figure
      label="GPUs holding a model"
      value={pool.total === 0 ? '—' : known === 0 ? 'Not reported' : `${num(pool.holding, 0)} of ${num(known, 0)}`}
      sub={sub}
    >
      {known > 0 && <Meter plain value={pool.holding} max={known} label="GPUs holding a model of the reported GPUs" />}
    </Figure>
  );
}

/** "3 of 4", with the GPUs the card's hosts do not report beside it, never as 0. */
function cardHolding(c: CardCapacity): string {
  const known = c.holding + c.free;
  if (known === 0) return 'not reported';
  const line = `${num(c.holding, 0)} of ${num(known, 0)}`;
  return c.unknown > 0 ? `${line} (+${num(c.unknown, 0)} not reported)` : line;
}

function NodeName({ r }: { r: NodeRow }) {
  // A cloud host shows its public IP like other nodes show their key.
  const address = r.cloud && !r.sub ? hostAddress(r.cloud) : null;
  return (
    <Box>
      <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.name}</Typography>
      {r.sub && <Mono title={r.sub}>{shortKey(r.sub, 8, 6)}</Mono>}
      {address && <Mono>{address}</Mono>}
    </Box>
  );
}

/** An opened pending host: what was ordered, until its node reports. */
function PendingHost({ h }: { h: CloudHost }) {
  return (
    <Stack spacing={1}>
      <Typography sx={text.secondary}>
        This host has not reported to the cluster yet. It joins this table when its node does.
      </Typography>
      <Facts
        items={[
          ['Machine', h.label],
          ['Started', ago(h.created_at)],
          ['Endpoint', h.endpoint ?? '—'],
          ['Model to preload', preloadWords(h.preload)],
        ]}
      />
    </Stack>
  );
}

/** An opened stopped host: what it was and what it cost, until it starts again. */
function StoppedHost({ h }: { h: CloudHost }) {
  return (
    <Stack spacing={1}>
      <Typography sx={text.secondary}>
        This host is stopped and does not bill for its GPUs. Its weights volume is kept; start it again to bring the
        same node back.
      </Typography>
      <Facts
        items={[
          ['Machine', h.label],
          ['Stopped', ago(h.stopped_at)],
          ['Ran', `${minutesWords(h.ran_minutes)} · ${money(h.total_cost)} in total`],
          ['Model that was loaded', preloadWords(h.preload)],
          ['Weights volume', h.volume_id || '—'],
          ['Node ID', h.node_id ? <Mono title={h.node_id}>{shortKey(h.node_id, 8, 6)}</Mono> : '—'],
          ...(h.key_released
            ? ([['Node key', 'Given to another host; starting again may use a different node ID']] as [
                string,
                string,
              ][])
            : []),
        ]}
      />
    </Stack>
  );
}

/**
 * Each model on the node with its state and the GPUs it holds. An open row
 * lists them in its detail (with Settings and Unload), so this cell then steps aside.
 */
function Instances({ r, open }: { r: NodeRow; open: boolean }) {
  if (r.cloud?.status === 'stopped') {
    const loaded = preloadWords(r.cloud.preload);
    return (
      <Box>
        <Quiet>—</Quiet>
        {loaded !== 'None' && <Typography sx={text.caption}>{loaded} was loaded</Typography>}
      </Box>
    );
  }
  const controls = modelControls(r).show;
  if (open && controls) return null;
  if (r.instances.length === 0) return <Quiet>No model</Quiet>;
  return (
    <Stack spacing={0.5}>
      {r.instances.map((i) => {
        const line = instanceLine(i, !r.remote);
        return (
          <Box key={i.key}>
            {controls ? (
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
              {line.gpus ? ` · ${line.gpus}` : ''}
            </Typography>
          </Box>
        );
      })}
    </Stack>
  );
}

function Utilisation({ r }: { r: NodeRow }) {
  if (r.gpus.length === 0) return r.remote ? <>—</> : <Quiet>No reading</Quiet>;
  const mean = meanUtilisation(r.gpus);
  if (mean === null) return <Quiet>No reading</Quiet>;
  return (
    <Box>
      {percent(mean, 1)}
      {r.gpus.length > 1 && <Typography sx={text.caption}>mean of {r.gpus.length} GPUs</Typography>}
    </Box>
  );
}

function Vram({ gpus }: { gpus: GpuRow[] }) {
  if (gpus.length === 0) return <>—</>;
  const v = vramTotals(gpus);
  if (!v) return <Quiet>No reading</Quiet>;
  return <QuotaBar total={v.total} quota={null} used={v.used} format={bytes} noQuota totalLabel="of GPU memory" />;
}

/** An opened node: one card per GPU, then when it was last read. */
function NodeDetail({ r, onChanged }: { r: NodeRow; onChanged: () => void }) {
  return (
    <Stack spacing={1.5}>
      <ModelControl r={r} onChanged={onChanged} />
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

/** The node's model instances with Settings and Unload each, and Load a model; not for a host with no GPU. */
function ModelControl({ r, onChanged }: { r: NodeRow; onChanged: () => void }) {
  const { show, offline } = modelControls(r);
  if (!show) return null;
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ paddingBottom: '6px' }}>
        <Typography sx={text.label}>Model instances</Typography>
        <LoadModelButton nodeId={r.key} offline={offline} onLoaded={onChanged} />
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
              alignItems="center"
              sx={{ padding: '6px 0', borderTop: `1px solid ${color.grid}` }}
            >
              <Box minWidth={0}>
                <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
                  {line.name}
                </Typography>
                <Typography component="span" sx={text.caption}>
                  {' '}
                  · {line.state}
                  {line.gpus ? ` · ${line.gpus}` : ''}
                </Typography>
              </Box>
              <InstanceActions
                nodeId={r.key}
                model={{ bucket: i.bucket, name: i.name, version: i.version, status: i.status }}
                deviceIds={i.gpuIds}
                offline={offline}
                onChanged={onChanged}
              />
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
