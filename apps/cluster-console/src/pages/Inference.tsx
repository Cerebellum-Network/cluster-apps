import { useMemo, useRef, type ReactNode } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { FleetView, InferenceHistory, InferenceNodeMetrics } from '~/api/metricsTypes';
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
  SectionTitle,
  Status,
  text,
} from '~/components/ui';
import { ago, bytes, compact, num, percent, shortKey } from '~/format';
import { useView } from '~/hooks/useView';

import {
  capacityByCard,
  cardsLine,
  gpuIds,
  metricsFor,
  poolCapacity,
  poolGrid,
  poolHosts,
  type CardCapacity,
  type GridModel,
  type PoolHost,
} from './gpuPool';
import { aligned, joinModels, lastKnown, missingLine, nowLoad, peakOf, sumKnown, type ModelRow } from './serviceMath';

const NO_QUOTA = 'The resource manager does not reserve a per-service quota yet.';
const DEFAULT_DAYS = 7;

/**
 * Inference (mockup b2): the cluster first (requests at once now, the peak,
 * refusals, GPU units), then one row per model that opens in place on the
 * nodes serving it, then the GPUs.
 */
export function Inference() {
  const f = useFilters(['days']);
  const days = f.values.days === '30' ? 30 : DEFAULT_DAYS;
  const iv = useView<InferenceView>('/inference', undefined, 30_000);
  const hv = useView<InferenceHistory>('/inference/history', { days }, 300_000);
  const dv = useView<DACView>('/dac', { hours: 24 }, 300_000);
  const fv = useView<FleetView>('/fleet', undefined, 60_000);
  const nv = useView<NodesView>('/nodes', undefined, 30_000);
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
  const grid = useMemo(() => (hosts ? poolGrid(hosts) : null), [hosts]);
  const gpuHosts = useMemo(() => hostRows(hosts ?? [], fv.data?.inference ?? []), [hosts, fv.data]);

  const stale = hv.loading && hist !== hv.data;
  const missing = missingLine([now?.missing, hist?.missing, fv.data?.missing, nv.data?.missing]);
  const settled = (now || iv.error) && (hist || hv.error);

  return (
    <>
      <PageHeader
        title="Inference"
        subtitle="Whether the models keep up: requests at once against capacity, refusals and GPU units served, then each model and GPU."
        updatedAt={iv.updatedAt ?? hv.updatedAt}
        onRefresh={() => [iv, hv, dv, fv, nv].forEach((x) => x.refresh())}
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

          <Figures columns={4}>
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
          </Figures>

          <Box>
            <SectionTitle sub="Which GPU of which host holds which model, and which are free. A loaded model holds its GPUs even when idle.">
              GPU pool
            </SectionTitle>
            <Stack spacing={2}>
              {nv.error && !nv.data && <CouldNotRead error={nv.error} what="the GPU pool" />}
              {!nv.data && !nv.error && <Loading />}
              {pool && grid && hosts && (
                <>
                  <PoolFigures pool={pool} cards={cards} />
                  <Panel
                    flush
                    title="Models on hosts"
                    subtitle="The GPUs of each host that hold a model, and the free ones."
                  >
                    <RowsTable
                      rows={[
                        ...grid.models.map((m): GridRow => ({ key: m.key, free: false, model: m, cells: m.cells })),
                        { key: 'free', free: true, model: null, cells: grid.free },
                      ]}
                      rowKey={(r) => r.key}
                      empty="No node reports an inference module."
                      columns={[
                        {
                          label: 'Model',
                          sticky: true,
                          render: (r) => (
                            <Box sx={{ whiteSpace: 'nowrap' }}>
                              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{r.model?.name ?? 'Free'}</Typography>
                              {r.model?.ambiguous && (
                                <Typography sx={text.caption}>
                                  bucket {r.model.bucket} · {r.model.version}
                                </Typography>
                              )}
                            </Box>
                          ),
                        },
                        ...hosts.map((h, i) => ({
                          label: <HostHead h={h} />,
                          render: (r: GridRow) => <GpuCell ids={r.cells[i]} free={r.free} host={h} />,
                        })),
                      ]}
                    />
                  </Panel>
                  {pool.unknown > 0 && (
                    <NotYet why="A host that is not healthy, or whose inference runtime is older and does not report which GPUs a model holds, has its GPUs counted neither as holding nor as free.">
                      which GPUs hold a model on {pool.unknown} {pool.unknown === 1 ? 'GPU' : 'GPUs'} of hosts that do
                      not report it.
                    </NotYet>
                  )}
                </>
              )}
            </Stack>
          </Box>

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

          <Box>
            <SectionTitle sub="Each inference host, its GPU cards and their use now. A loaded model holds its memory even when idle.">
              Hosts and GPUs
            </SectionTitle>
            <Panel flush>
              {fv.error && !fv.data && gpuHosts.length === 0 ? (
                <Box sx={{ padding: '16px 22px' }}>
                  <CouldNotRead error={fv.error} what="the GPUs" />
                </Box>
              ) : !fv.data && !nv.data ? (
                <Loading />
              ) : (
                <RowsTable
                  rows={gpuHosts}
                  rowKey={(g) => g.name}
                  empty="No inference host reports."
                  columns={[
                    {
                      label: 'Host',
                      render: (g) => <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{g.name}</Typography>,
                    },
                    {
                      label: 'Provider',
                      render: (g) => (g.pool ? (g.pool.provider ?? <Quiet>Not reported</Quiet>) : '—'),
                    },
                    {
                      label: 'GPU cards',
                      render: (g) =>
                        g.pool ? cardsLine(g.pool) || <Quiet>No GPU reported</Quiet> : <Quiet>Not reported</Quiet>,
                    },
                    { label: 'Version', render: (g) => g.metrics?.version ?? '—' },
                    { label: 'Status', render: (g) => <UpStatus up={g.metrics?.up ?? null} /> },
                    {
                      label: 'GPU utilisation',
                      render: (g) =>
                        g.metrics ? (
                          <PerGpu
                            node={g.metrics}
                            render={(gpu, i) => `GPU ${g.pool?.gpus[i]?.id ?? i}: ${percent(gpu.utilization, 1)}`}
                          />
                        ) : (
                          <Quiet>No reading</Quiet>
                        ),
                    },
                    {
                      label: 'VRAM',
                      width: 340,
                      render: (g) =>
                        g.metrics ? (
                          <PerGpu
                            node={g.metrics}
                            render={(gpu) => (
                              <Box sx={{ width: '100%' }}>
                                <QuotaBar
                                  total={gpu.memory_total_bytes}
                                  quota={null}
                                  used={gpu.memory_used_bytes}
                                  format={bytes}
                                  quotaMissing={NO_QUOTA}
                                  totalLabel="of GPU memory"
                                />
                              </Box>
                            )}
                          />
                        ) : (
                          <Quiet>No reading</Quiet>
                        ),
                    },
                  ]}
                  detail={(g) => (
                    <Facts
                      items={[
                        ['Last reading', ago(g.metrics?.last_seen ?? null)],
                        ...(g.metrics?.gpus ?? []).map((gpu, i): [string, ReactNode] => [
                          `GPU ${g.pool?.gpus[i]?.id ?? i}`,
                          <Mono key={gpu.id}>{gpu.id}</Mono>,
                        ]),
                      ]}
                    />
                  )}
                />
              )}
            </Panel>
          </Box>
        </Stack>
      )}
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
  return `${nodes.filter((x) => x.status === 'ready').length} ready of ${nodes.length}`;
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
  const words = x.status ? x.status[0].toUpperCase() + x.status.slice(1).replace(/_/g, ' ') : 'No status';
  return <Status tone="neutral">{words}</Status>;
}

/** One line per GPU of a node, the same height in each column so they line up. */
function PerGpu({
  node,
  render,
}: {
  node: InferenceNodeMetrics;
  render: (gpu: InferenceNodeMetrics['gpus'][number], i: number) => ReactNode;
}) {
  if (node.gpus.length === 0) return <Typography sx={text.caption}>No GPU reported</Typography>;
  return (
    <Stack spacing={1}>
      {node.gpus.map((gpu, i) => (
        <Box key={gpu.id || i} sx={{ minHeight: 56, display: 'flex', alignItems: 'center' }}>
          {render(gpu, i)}
        </Box>
      ))}
    </Stack>
  );
}

function UpStatus({ up }: { up: boolean | null }) {
  if (up === null) return <Status tone="neutral">No reading</Status>;
  return up ? <Status tone="success">Up</Status> : <Status tone="danger">Down</Status>;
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

interface HostRow {
  name: string;
  pool: PoolHost | null;
  metrics: InferenceNodeMetrics | null;
}

/** One row per inference host: the resource manager's report joined to its metrics, either side alone if the other is missing. */
function hostRows(hosts: readonly PoolHost[], metrics: readonly InferenceNodeMetrics[]): HostRow[] {
  const used = new Set<InferenceNodeMetrics>();
  const rows = hosts.map((h): HostRow => {
    const m = metricsFor(h, metrics);
    if (m) used.add(m);
    return { name: h.host, pool: h, metrics: m };
  });
  for (const m of metrics) if (!used.has(m)) rows.push({ name: m.node, pool: null, metrics: m });
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

const Quiet = ({ children }: { children: ReactNode }) => <Typography sx={text.caption}>{children}</Typography>;

/** GPUs holding a model against free, across the pool, then per card. */
function PoolFigures({ pool, cards }: { pool: ReturnType<typeof poolCapacity>; cards: CardCapacity[] }) {
  const known = pool.holding + pool.free;
  const unknown = pool.unknown > 0 ? `${num(pool.unknown, 0)} not reported` : '';
  return (
    <Figures columns={2}>
      <Figure
        label="GPUs holding a model"
        value={pool.total === 0 ? '—' : known === 0 ? 'Not reported' : `${num(pool.holding, 0)} of ${num(known, 0)}`}
        sub={
          pool.total === 0
            ? 'No host reports a GPU.'
            : [unknown, cardLines(cards, (c) => cardHolding(c))].filter(Boolean).join(' · ')
        }
      >
        {known > 0 && (
          <Meter plain value={pool.holding} max={known} label="GPUs holding a model of the reported GPUs" />
        )}
      </Figure>
      <Figure
        label="Free GPUs"
        value={pool.total === 0 || known === 0 ? '—' : num(pool.free, 0)}
        sub={
          pool.total === 0
            ? undefined
            : known === 0
              ? `${num(pool.unknown, 0)} not reported`
              : pool.free === 0
                ? pool.unknown > 0
                  ? `None free among the reported · ${unknown}`
                  : 'None free now.'
                : [
                    cardLines(
                      cards.filter((c) => c.free > 0),
                      (c) => num(c.free, 0),
                    ),
                    unknown,
                  ]
                    .filter(Boolean)
                    .join(' · ')
        }
      />
    </Figures>
  );
}

/** "3 of 4", with the GPUs the card's hosts do not report beside it, never as 0. */
function cardHolding(c: CardCapacity): string {
  const known = c.holding + c.free;
  if (known === 0) return 'not reported';
  const line = `${num(c.holding, 0)} of ${num(known, 0)}`;
  return c.unknown > 0 ? `${line} (+${num(c.unknown, 0)} not reported)` : line;
}

/** One entry per card: "H100 80GB 10 of 12". */
function cardLines(cards: CardCapacity[], line: (c: CardCapacity) => string): string {
  return cards.map((c) => `${c.card ?? 'Unnamed card'} ${line(c)}`).join(' · ');
}

interface GridRow {
  key: string;
  free: boolean;
  model: GridModel | null;
  cells: (string[] | null)[];
}

function HostHead({ h }: { h: PoolHost }) {
  return (
    <Box sx={{ minWidth: 110, maxWidth: 220 }}>
      <Box sx={{ fontWeight: 600, color: color.text, textTransform: 'none', letterSpacing: 0 }}>{h.host}</Box>
      <Box
        component="span"
        sx={{ display: 'block', fontWeight: 400, textTransform: 'none', letterSpacing: 0, whiteSpace: 'normal' }}
      >
        {[h.healthy ? '' : 'not healthy', cardsLine(h) || 'No GPU', h.provider].filter(Boolean).join(' · ')}
      </Box>
    </Box>
  );
}

/** The GPUs of one host for one row: their numbers, "—" for none, and why a host that does not say, does not. */
function GpuCell({ ids, free, host }: { ids: string[] | null; free: boolean; host: PoolHost }) {
  if (ids === null) return <Quiet>{host.healthy ? 'Not reported' : 'Not healthy'}</Quiet>;
  if (ids.length === 0) return <Box sx={{ color: color.textTertiary }}>{host.gpus.length === 0 ? 'No GPU' : '—'}</Box>;
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" component="span">
      <Status tone={free ? 'success' : 'primary'}>GPU {gpuIds(ids)}</Status>
    </Stack>
  );
}
