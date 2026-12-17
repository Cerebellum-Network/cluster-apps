import { useState, type ReactNode } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ArrowBack } from '@mui/icons-material';
import { Alert, Button, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Link as RouterLink, useParams } from 'react-router-dom';

import { ApiError } from '~/api/client';
import type { NodeEarning, NodeEarnings, NodeHour } from '~/api/earnings';
import { joinApi, type HourLoad, type Machine, type MachineLoad, type ProviderInvite } from '~/api/join';
import { SERIES, TimeChart } from '~/components/charts';
import { useFilters } from '~/components/Filters';
import { ReportStrip } from '~/components/providerCharts';
import {
  CouldNotRead,
  DrawerBlock,
  Facts,
  Figure,
  Figures,
  Loading,
  Meter,
  Mono,
  PageHeader,
  Panel,
  Pill,
  RowsTable,
  SideDrawer,
  Status,
  text,
} from '~/components/ui';
import { ago, bytes, mib, plural, shortKey, shortTime } from '~/format';
import { usePoll } from '~/hooks/useView';
import { ConfirmDialog } from '~/modelControl/ConfirmDialog';
import { useSession } from '~/session/SessionProvider';

import { gpuKinds, machineRows, type MachineRow } from './machinesModel';
import { useMyMachines, useNodeEarnings } from './MyMachines';
import {
  disk,
  earningOf,
  gpuRows,
  hourStarts,
  kindRows,
  mean,
  onFor,
  PAYOUT,
  perSecond,
  requests,
  share,
  valuesAt,
  type GPURow,
  type KindRow,
} from './nodeHealthModel';
import { cereText, uptime, uptimeText } from './providerModel';

const HOUR_MS = 3_600_000;

/** How busy one machine was, per hour, read every minute; null when this backend does not keep it (404). */
function useMachineLoad(id: string, hours: number) {
  const { api } = useSession();
  return usePoll<MachineLoad | null>(
    `load:${id}:${hours}`,
    api,
    (signal) =>
      joinApi(api)
        .load(id, hours, signal)
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.isUnauthorized)
            window.dispatchEvent(new Event('cluster-console:session-expired'));
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
    60_000,
  );
}

/**
 * One of the provider's nodes (Dragon 2 P20): how its machine is doing (CPU,
 * memory, disk, traffic, every GPU), what it did and earned, and its place in
 * the cluster. A GPU's own charts open from the side.
 */
export function ProviderNode() {
  const id = useParams().id ?? '';
  const { api } = useSession();
  const mine = useMyMachines(api);
  const invite = mine.data?.invites.find((i) => i.id === id);
  const row = machineRows(invite ? [invite] : [])[0];
  return (
    <>
      <Button
        component={RouterLink}
        to="/provider/nodes"
        size="small"
        variant="text"
        startIcon={<ArrowBack fontSize="small" />}
        sx={{ marginBottom: 1, marginLeft: -1 }}
      >
        My nodes
      </Button>
      {invite && row ? (
        <Node invite={invite} row={row} onLeave={() => mine.leave(invite.id)} />
      ) : mine.error ? (
        <CouldNotRead what="this node" error={mine.error} />
      ) : mine.loaded ? (
        <Panel title="No such node">
          <Typography sx={text.secondary}>This wallet has no node with this address.</Typography>
        </Panel>
      ) : (
        <Loading />
      )}
    </>
  );
}

function Node({ invite, row, onLeave }: { invite: ProviderInvite; row: MachineRow; onLeave: () => Promise<void> }) {
  const { info } = useSession();
  const f = useFilters(['hours', 'gpu']);
  const hours = f.values.hours === '168' ? 168 : 24;
  const period = hours === 24 ? '24 hours' : '7 days';
  const earnings = useNodeEarnings(hours);
  const load = useMachineLoad(invite.id, hours);
  const [leaving, setLeaving] = useState(false);

  const m = invite.machine;
  const now = Date.now();
  const starts = hourStarts(hours, now);
  const earning = earningOf(earnings.data, row.nodeKey);
  const up = uptime([invite], now);
  const gpus = m ? gpuRows(m) : [];
  const gpu = gpus.find((g) => f.values.gpu === String(g.index));

  return (
    <>
      <PageHeader
        title={row.name}
        subtitle={
          <Stack component="span" direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
            <Status tone={row.status[0]}>{row.status[1]}</Status>
            <span>
              {row.host} · {row.hardware}
            </span>
          </Stack>
        }
        actions={
          <>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={`${hours}`}
              onChange={(_, v) => v && f.set('hours', v === '24' ? '' : v)}
              aria-label="Period"
            >
              <ToggleButton value="24">24 h</ToggleButton>
              <ToggleButton value="168">7 days</ToggleButton>
            </ToggleButtonGroup>
            {row.canLeave && (
              <Button size="small" variant="outlined" color="secondary" onClick={() => setLeaving(true)}>
                Take out
              </Button>
            )}
          </>
        }
      />
      <Stack spacing={2}>
        <Banners row={row} m={m} />
        <Figures columns={4}>
          <Figure
            label={`Earned, ${period}`}
            value={earning ? cereText(earning.earned) : '—'}
            unit={earning ? 'CERE' : undefined}
            sub={
              earning
                ? earning.verifying_eras > 0
                  ? 'Its latest work is still being verified'
                  : 'Paid to your wallet'
                : 'No work recorded'
            }
          />
          <Figure
            label={`Work, ${period}`}
            value={earning ? plural(requests(earning.used), 'request') : '—'}
            sub={earning ? `${bytes(earning.used.transferred_bytes)} moved for customers` : undefined}
          />
          <Figure
            label="Uptime, 30 days"
            value={up ? uptimeText(up) : '—'}
            sub={up ? `Reported in ${up.reported} of ${up.possible} hours` : 'Counted once it is in the cluster'}
          >
            {row.reported && <ReportStrip days={row.reported.days} since={row.reported.since} now={now} />}
          </Figure>
          <Figure
            label="Last report"
            value={m ? ago(m.last_report_at, now) : '—'}
            sub={
              m
                ? [
                    m.report.load && `Machine on for ${onFor(m.report.load.uptime_s)}`,
                    m.report.node_version && `node ${m.report.node_version}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'The machine has not reported yet'
            }
          />
        </Figures>
        {earnings.error && !earnings.data && <CouldNotRead error={earnings.error} what="what the node earned" />}
        {load.error && !load.data && <CouldNotRead error={load.error} what="how busy the machine was" />}
        {m && <MachineCharts m={m} hours={load.data?.hours} starts={starts} />}
        {gpus.length > 0 && (
          <GPUs rows={gpus} hours={load.data?.hours} period={period} onOpen={(g) => f.set('gpu', String(g.index))} />
        )}
        {earning && <Work earning={earning} period={period} />}
        {earnings.data && earnings.data.not_split.eras > 0 && (
          <NotSplitNote n={earnings.data.not_split} period={period} />
        )}
        <Panel title="In the cluster">
          <Facts
            items={[
              ...facts(invite.allowlist?.added_at && ['Joined', shortTime(invite.allowlist.added_at)]),
              ...facts(invite.join?.stash && ['Deposit', 'Covered by the cluster']),
              [
                'Payouts to',
                <Mono key="w" title={info?.account}>
                  {shortKey(info?.account)}
                </Mono>,
              ],
              ...facts(row.nodeKey && ['Node key', <Mono key="k">{row.nodeKey}</Mono>]),
            ]}
          />
        </Panel>
      </Stack>
      {gpu && (
        <GPUDrawer g={gpu} hours={load.data?.hours} starts={starts} period={period} onClose={() => f.set('gpu', '')} />
      )}
      <TakeOut name={row.name} open={leaving} onClose={() => setLeaving(false)} onLeave={onLeave} />
    </>
  );
}

/** A fact that may not be known. */
const facts = (f: [string, ReactNode] | null | undefined | false | ''): [string, ReactNode][] => (f ? [f] : []);

/** What needs the provider: a machine out of touch, a problem it reports, a join to finish. */
function Banners({ row, m }: { row: MachineRow; m: Machine | undefined }) {
  const problems = m?.online ? (m.report.problems ?? []) : [];
  return (
    <>
      {row.connecting && (
        <Alert
          severity="info"
          action={
            <Button component={RouterLink} to="/provider/connect" color="inherit" size="small">
              Continue
            </Button>
          }
        >
          <b>Not in the cluster yet.</b> Finish connecting it.
        </Alert>
      )}
      {row.status[1] === 'Offline' && m && (
        <Alert severity="error">
          <b>No report since {shortTime(m.last_report_at)}.</b> Check that the machine is on and has a network, then run{' '}
          <Mono>systemctl status ddc-provider-agent</Mono> on it.
        </Alert>
      )}
      {problems.length > 0 && (
        <Alert severity="warning">
          <b>The machine reports a problem.</b>
          {problems.map((p) => (
            <Typography key={p} sx={{ fontSize: 13, marginTop: '4px', wordBreak: 'break-word' }}>
              {p}
            </Typography>
          ))}
        </Alert>
      )}
      {row.status[1] === 'Leaving' && (
        <Alert severity="info">
          <b>Leaving the cluster.</b> It gets no new work. Work it already did is still verified and paid.
        </Alert>
      )}
    </>
  );
}

/** CPU, memory, disk and traffic: each now (or at the last report) and over the period. */
function MachineCharts({ m, hours, starts }: { m: Machine; hours: HourLoad[] | undefined; starts: number[] }) {
  const l = m.report.load;
  const hw = m.report.hardware;
  if (!l)
    return (
      <Panel title="The machine">
        <Typography sx={text.secondary}>
          This machine’s agent is older and does not report how busy it is. Run the connect command on it again to
          update the agent.
        </Typography>
      </Panel>
    );
  const when = m.online ? 'now' : 'at its last report';
  const memory = hw?.memory_mb ?? 0;
  const d = disk(m);
  const cpu = valuesAt(starts, hours, (h) => h.cpu_percent);
  const mem = valuesAt(starts, hours, (h) => h.memory_used_mb);
  // No machine uses nothing of its disk: 0 is an hour whose reports did not say.
  const used = valuesAt(starts, hours, (h) => h.disk_used_gb || undefined);
  const into = valuesAt(starts, hours, (h) => h.net_in_bytes_per_s);
  const out = valuesAt(starts, hours, (h) => h.net_out_bytes_per_s);
  const average = (v: (number | null)[], say: (n: number) => string) => {
    const a = mean(v);
    return a === null ? '—' : `${say(a)} avg`;
  };
  const gb = (n: number) => bytes(n * 1e9);
  return (
    <Box
      sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } }}
    >
      <Panel title="CPU" subtitle={`${share(l.cpu_percent)} of ${plural(hw?.cpus ?? 0, 'core')} ${when}`}>
        <Meter value={l.cpu_percent} max={100} label={`CPU: ${share(l.cpu_percent)}`} />
        <Chart
          label="CPU use"
          starts={starts}
          series={[{ label: 'CPU', values: cpu, total: average(cpu, share) }]}
          format={share}
          max={100}
        />
      </Panel>
      <Panel title="Memory" subtitle={`${mib(l.memory_used_mb)} of ${mib(memory)} ${when}`}>
        <Meter value={l.memory_used_mb} max={memory} label={`Memory: ${mib(l.memory_used_mb)} of ${mib(memory)}`} />
        <Chart
          label="Memory used"
          starts={starts}
          series={[{ label: 'Memory', values: mem, total: average(mem, mib) }]}
          format={mib}
          max={memory || undefined}
        />
      </Panel>
      <Panel
        title="Disk"
        subtitle={
          d
            ? `${gb(d.usedGB)} of ${gb(d.totalGB)} ${when} · the node’s data takes ${bytes(l.node_data_mb * 1_048_576)}`
            : 'Its size is not reported'
        }
      >
        {d && (
          <>
            <Meter value={d.usedGB} max={d.totalGB} label={`Disk: ${gb(d.usedGB)} of ${gb(d.totalGB)}`} />
            <Chart
              label="Disk used"
              starts={starts}
              series={[{ label: 'Disk', values: used, total: average(used, gb) }]}
              format={gb}
              max={d.totalGB}
            />
          </>
        )}
      </Panel>
      <Panel
        title="Traffic"
        subtitle={`${perSecond(l.net_in_bytes_per_s)} in, ${perSecond(l.net_out_bytes_per_s)} out ${when} · everything the machine sends and receives`}
      >
        <Box sx={{ height: 8 }} />
        <Chart
          label="Traffic in and out"
          starts={starts}
          series={[
            { label: 'In', values: into, total: average(into, perSecond) },
            { label: 'Out', values: out, total: average(out, perSecond) },
          ]}
          format={perSecond}
        />
      </Panel>
    </Box>
  );
}

const COLORS = [SERIES.billed, SERIES.measured];

/** A small chart by hour, one or two series in one unit. */
function Chart({
  label,
  starts,
  series,
  format,
  max,
}: {
  label: string;
  starts: number[];
  series: { label: string; values: (number | null)[]; total: string }[];
  format: (n: number) => string;
  max?: number;
}) {
  return (
    <Box sx={{ marginTop: 2 }}>
      <TimeChart
        label={`${label}, by hour`}
        starts={starts}
        stepMs={HOUR_MS}
        height={120}
        axisWidth={76}
        max={max}
        format={format}
        axis={format}
        series={series.map((s, i) => ({ key: `s${i}`, color: COLORS[i], ...s }))}
      />
    </Box>
  );
}

/** Every GPU of the machine, how busy each is now and was over the period. */
function GPUs({
  rows,
  hours,
  period,
  onOpen,
}: {
  rows: GPURow[];
  hours: HourLoad[] | undefined;
  period: string;
  onOpen: (g: GPURow) => void;
}) {
  const busy = mean(rows.map((g) => g.load?.use_percent ?? null));
  const average = (g: GPURow) =>
    mean((hours ?? []).map((h) => h.gpus?.find((x) => x.index === g.index)?.use_percent ?? null));
  return (
    <Panel
      title={plural(rows.length, 'GPU')}
      subtitle={`${gpuKinds(rows.map((g) => g.name))}${busy === null ? '' : ` · ${share(busy)} busy on average now`}. Select one to see it over time.`}
      flush
    >
      <RowsTable<GPURow>
        rows={rows}
        rowKey={(g) => String(g.index)}
        rowHeight={56}
        onOpen={onOpen}
        columns={[
          {
            label: 'GPU',
            render: (g) => (
              <>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>GPU {g.index}</Typography>
                <Typography sx={text.caption}>{g.name}</Typography>
              </>
            ),
          },
          {
            label: 'Use now',
            width: 200,
            render: (g) =>
              g.load ? (
                <Gauge
                  value={g.load.use_percent}
                  max={100}
                  say={share(g.load.use_percent)}
                  label={`GPU ${g.index} use`}
                />
              ) : (
                'Not reported'
              ),
          },
          {
            label: 'Memory',
            width: 240,
            render: (g) =>
              g.load ? (
                <Gauge
                  value={g.load.memory_used_mb}
                  max={g.load.memory_total_mb}
                  say={`${mib(g.load.memory_used_mb)} of ${mib(g.load.memory_total_mb)}`}
                  label={`GPU ${g.index} memory`}
                />
              ) : (
                '—'
              ),
          },
          {
            label: 'Temperature',
            align: 'right',
            render: (g) => (g.load?.temperature_c ? `${g.load.temperature_c} °C` : '—'),
          },
          {
            label: `Average use, ${period}`,
            align: 'right',
            render: (g) => {
              const a = average(g);
              return a === null ? '—' : share(a);
            },
          },
        ]}
      />
    </Panel>
  );
}

/** A busy GPU is what a provider wants: a high share is no warning. */
function Gauge({ value, max, say, label }: { value: number; max: number; say: string; label: string }) {
  return (
    <Stack spacing="4px">
      <Typography sx={{ fontSize: 13 }}>{say}</Typography>
      <Meter plain value={value} max={max} label={`${label}: ${say}`} />
    </Stack>
  );
}

function GPUDrawer({
  g,
  hours,
  starts,
  period,
  onClose,
}: {
  g: GPURow;
  hours: HourLoad[] | undefined;
  starts: number[];
  period: string;
  onClose: () => void;
}) {
  const at = (pick: (x: NonNullable<HourLoad['gpus']>[number]) => number | undefined) =>
    valuesAt(starts, hours, (h) => {
      const x = h.gpus?.find((y) => y.index === g.index);
      return x && pick(x);
    });
  const celsius = (n: number) => `${Math.round(n)} °C`;
  const chart = (label: string, values: (number | null)[], format: (n: number) => string, max?: number) => {
    const a = mean(values);
    return (
      <DrawerBlock title={`${label}, ${period}`}>
        <Chart
          label={`GPU ${g.index} ${label.toLowerCase()}`}
          starts={starts}
          series={[{ label, values, total: a === null ? '—' : `${format(a)} avg` }]}
          format={format}
          max={max}
        />
      </DrawerBlock>
    );
  };
  return (
    <SideDrawer open onClose={onClose} title={`GPU ${g.index}`} subtitle={g.name}>
      {g.load ? (
        <>
          {chart(
            'Use',
            at((x) => x.use_percent),
            share,
            100,
          )}
          {chart(
            'Memory',
            at((x) => x.memory_used_mb),
            mib,
            g.load.memory_total_mb || undefined,
          )}
          {g.load.temperature_c
            ? chart(
                'Temperature',
                at((x) => x.temperature_c),
                celsius,
                100,
              )
            : null}
        </>
      ) : (
        <Typography sx={text.secondary}>
          This GPU does not report how busy it is: the machine’s agent is older, or the GPU is split into parts.
        </Typography>
      )}
    </SideDrawer>
  );
}

const HOURS_SHOWN = 12;

/** What the node earned, by kind of work and by hour. */
function Work({ earning, period }: { earning: NodeEarning; period: string }) {
  const [shown, setShown] = useState(HOURS_SHOWN);
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        alignItems: 'start',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(0, 3fr)' },
      }}
    >
      <Panel
        title="Earned by kind of work"
        subtitle={`Last ${period}. The cluster pays your wallet, not each node: a node’s part is what its work was worth at the cluster’s prices.`}
        flush
      >
        <RowsTable<KindRow>
          rows={kindRows(earning)}
          rowKey={(r) => r.kind}
          columns={[
            { label: 'Work', render: (r) => r.kind },
            { label: 'Used', align: 'right', render: (r) => r.used },
            { label: 'Earned, CERE', align: 'right', render: (r) => cereText(r.earned) },
          ]}
        />
      </Panel>
      <Panel title="Work by hour" subtitle={`Last ${period}, hours with work only.`} flush>
        <RowsTable<NodeHour>
          rows={earning.hours.slice(0, shown)}
          rowKey={(h) => h.hour}
          columns={[
            { label: 'Hour', render: (h) => shortTime(h.hour) },
            { label: 'Requests', align: 'right', render: (h) => requests(h.used).toLocaleString('en-US') },
            { label: 'Data', align: 'right', render: (h) => bytes(h.used.transferred_bytes) },
            { label: 'Earned, CERE', align: 'right', render: (h) => cereText(h.earned) },
            { label: 'Payout', render: (h) => <Pill tone={PAYOUT[h.payout][0]}>{PAYOUT[h.payout][1]}</Pill> },
          ]}
        />
        {earning.hours.length > shown && (
          <Box sx={{ padding: '10px 22px 14px' }}>
            <Button size="small" onClick={() => setShown((n) => n + 2 * HOURS_SHOWN)}>
              Show more
            </Button>
          </Box>
        )}
      </Panel>
    </Box>
  );
}

/** Rewards no node can be named for. */
function NotSplitNote({ n, period }: { n: NodeEarnings['not_split']; period: string }) {
  return (
    <Panel title="Paid, but not shown by node">
      <Typography sx={text.secondary}>
        Your wallet was also paid {cereText(n.rewarded)} CERE in the last {period} for {plural(n.eras, 'era')}. Which
        node did that work was not recorded.
      </Typography>
    </Panel>
  );
}

function TakeOut({
  name,
  open,
  onClose,
  onLeave,
}: {
  name: string;
  open: boolean;
  onClose: () => void;
  onLeave: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const close = () => {
    setError(null);
    onClose();
  };
  const takeOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await onLeave();
      close();
    } catch (e) {
      setError({ title: 'Could not take it out', detail: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog
      open={open}
      title={`Take ${name} out of the cluster?`}
      confirmLabel="Take it out"
      danger
      busy={busy}
      error={error}
      onCancel={close}
      onConfirm={() => void takeOut()}
    >
      <Typography sx={{ fontSize: 14 }}>
        The cluster removes it right away and it gets no new work. Work it already did is still verified and paid.
      </Typography>
      <Typography sx={{ ...text.secondary, mt: 1.5 }}>
        The deposit the cluster put down for it goes back to the cluster after the unbonding period. To come back later,
        connect the machine again from My nodes.
      </Typography>
    </ConfirmDialog>
  );
}
