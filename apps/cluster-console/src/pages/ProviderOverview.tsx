import { useMemo } from 'react';
import { Link as RouterLink, useNavigate, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Alert, Button } from '@mui/material';

import { ApiError } from '~/api/client';
import { earningsApi, type Earnings } from '~/api/earnings';
import { DayBars, ReportStrip } from '~/components/providerCharts';
import type { ShellContext } from '~/components/Shell';
import {
  CouldNotRead,
  Figure,
  Figures,
  Loading,
  Mono,
  PageHeader,
  Panel,
  RowsTable,
  Status,
  text,
} from '~/components/ui';
import { ago, shortTime } from '~/format';
import { usePoll } from '~/hooks/useView';
import { useSession } from '~/session/SessionProvider';

import { machineRows, type MachineRow, nodePath } from './machinesModel';
import { ConnectButton, useMyMachines } from './MyMachines';
import {
  cereText,
  dayBars,
  dayChange,
  everyText,
  inCluster,
  minutesText,
  offline,
  payEveryMinutes,
  payoutsLate,
  recent,
  notKnown,
  readStale,
  uptime,
  uptimeText,
} from './providerModel';

/** The provider account's rewards, read every minute; null data when this backend keeps no payouts (404). */
export function useEarnings(days: number, provider: string | null) {
  const { api } = useSession();
  return usePoll<Earnings | null>(
    `earnings:${days}:${provider ?? ''}`,
    api,
    (signal) =>
      earningsApi(api)
        .read(days, provider, signal)
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.isUnauthorized)
            window.dispatchEvent(new Event('cluster-console:session-expired'));
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
    60_000,
  );
}

const CERE = (planck: string) => (
  <>
    {cereText(planck)}
    <Box component="span" sx={{ fontSize: 15, fontWeight: 600, color: 'inherit', opacity: 0.6, marginLeft: '6px' }}>
      CERE
    </Box>
  </>
);

/**
 * The provider's first page: is every node working, and what did they earn.
 * Earnings are the chain's payouts to the provider account; nodes are the
 * machines this wallet connected (T30) with the hours each reported in.
 */
export function ProviderOverview() {
  const { api, info } = useSession();
  const { provider } = useOutletContext<ShellContext>();
  const navigate = useNavigate();
  // The machines are the wallet's own; a provider it acts for shows earnings only.
  const own = !provider || provider.self;
  const machines = useMyMachines(api);
  const earnings = useEarnings(30, own ? null : provider.account);
  // The 7 days are the last 168 hours, as on Earnings: the backend sums them.
  const week = useEarnings(7, own ? null : provider.account).data;
  const now = Date.now();

  const invites = useMemo(() => (own ? (machines.data?.invites ?? []) : []), [own, machines.data]);
  const rows = useMemo(() => machineRows(invites).filter((r) => r.status[1] !== 'Removed'), [invites]);
  const inClusterCount = invites.filter(inCluster).length;
  const down = offline(invites);
  const connecting = rows.filter((r) => r.connecting);
  const e = earnings.data;
  const up = uptime(invites, now);

  if (!machines.loaded || (earnings.loading && !earnings.data && !earnings.error)) return <Loading />;

  const nothingYet = rows.length === 0 && (!e || e.eras_in_window === 0);
  const unknown = e ? notKnown(e, 30, now) : null;
  const stale = e ? readStale(e, now) : null;
  const neverPaid = e && e.eras_in_window === 0 && inClusterCount > 0 && !unknown;
  const every = e ? payEveryMinutes(e.eras) : null;
  // A cluster that seems quiet while our reads are old is our gap, not the cluster's.
  const late = e && stale === null ? payoutsLate(e.last_paid, every, now) : null;

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={`Your nodes in ${info?.cluster.name || 'this cluster'} and what they earn. Amounts in CERE.`}
        actions={own ? <ConnectButton data={machines.data} /> : undefined}
      />

      <Stack spacing={2}>
        {down.map((d) => (
          <Alert
            key={d.id}
            severity="error"
            action={
              <Button component={RouterLink} to="/provider/nodes" color="inherit" size="small">
                My nodes
              </Button>
            }
          >
            <b>
              {d.name} has not reported since {shortTime(d.since)}
            </b>{' '}
            ({ago(d.since)}). It gets no work while offline. Check that the machine is on and that{' '}
            <Mono>ddc-provider-agent</Mono> and the node are running.
          </Alert>
        ))}
        {connecting.length > 0 && (
          <Alert
            severity="info"
            action={
              <Button component={RouterLink} to="/provider/connect" color="inherit" size="small">
                Continue
              </Button>
            }
          >
            <b>{connecting[0].name === 'New machine' ? 'A machine' : connecting[0].name} is still connecting.</b> It
            starts earning once it is in the cluster.
          </Alert>
        )}
        {e && stale !== null && <StaleRead minutes={stale} at={e.last_read_at} />}
        {unknown && (
          <Alert
            severity="info"
            action={
              <Button component={RouterLink} to="/provider/earnings" color="inherit" size="small">
                Earnings
              </Button>
            }
          >
            <b>Some earnings are not known yet.</b> {unknown}
          </Alert>
        )}
        {late !== null && every && (
          <Alert severity="warning">
            <b>The cluster has not paid an era for {minutesText(late)}.</b> Before that it paid {everyText(every)}. Your
            nodes keep working; payouts show here as the cluster pays the next eras.
          </Alert>
        )}
        {neverPaid && e && (
          <Alert severity={e.last_paid ? 'success' : 'warning'}>
            {e.last_paid ? (
              <>
                <b>{inClusterCount === 1 ? 'Your node is' : `Your ${inClusterCount} nodes are`} in the cluster.</b>{' '}
                Earnings show here after the first era that pays you: work is verified, then paid at the end of each
                era. The cluster last paid era {e.last_paid.era}
                {e.last_paid.paid_at ? `, ${ago(e.last_paid.paid_at)}` : ''}.
              </>
            ) : (
              <>
                <b>This cluster has not paid any era yet.</b> Your node is in the cluster, but there are no payouts to
                show until the cluster pays its first era.
              </>
            )}
          </Alert>
        )}

        {nothingYet ? (
          <Panel>
            <Stack spacing={1.25} alignItems="flex-start" sx={{ padding: '18px 4px' }}>
              <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700 }}>
                No nodes yet
              </Typography>
              <Typography sx={{ ...text.secondary, maxWidth: 520 }}>
                {own
                  ? 'Connect a machine with the link a cluster manager sends you: one command on the machine, then one signature. Its earnings and uptime show here.'
                  : 'This provider has no payouts from this cluster in the last 30 days.'}
              </Typography>
            </Stack>
          </Panel>
        ) : (
          <>
            {earnings.error && !e && <CouldNotRead what="your earnings" error={earnings.error.message} />}
            <Figures columns={4}>
              <Figure
                label="Earned, 24 hours"
                value={e ? CERE(e.last_24h) : '—'}
                sub={e ? dayChange(e.last_24h, e.prev_24h) : 'Payouts are not kept by this console backend'}
                to="/provider/earnings"
              />
              <Figure
                label="Earned, 7 days"
                value={week ? CERE(week.rewarded) : '—'}
                sub={
                  week
                    ? `${week.eras_in_window} ${week.eras_in_window === 1 ? 'era' : 'eras'} paid${every ? `, ${everyText(every)}` : ''}`
                    : ''
                }
                to="/provider/earnings"
              />
              <Figure
                label="Uptime, 30 days"
                value={up ? uptimeText(up) : '—'}
                sub={
                  up
                    ? `Reported in ${up.reported.toLocaleString('en-US')} of ${up.possible.toLocaleString('en-US')} hours`
                    : own
                      ? 'No node in the cluster yet'
                      : 'Shown for the machines you connected'
                }
              />
              <Figure
                label="Nodes"
                value={own ? String(inClusterCount) : '—'}
                sub={
                  own
                    ? [
                        'in the cluster',
                        down.length > 0 && `${down.length} offline`,
                        connecting.length > 0 && `${connecting.length} connecting`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Shown for the machines you connected'
                }
                to={own ? '/provider/nodes' : undefined}
              />
            </Figures>

            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', lg: own ? 'minmax(0, 5fr) minmax(0, 7fr)' : '1fr' },
              }}
            >
              <Panel
                title="Earned per day"
                subtitle="CERE paid to your wallet, last 14 days (UTC)."
                actions={
                  <Button component={RouterLink} to="/provider/earnings" size="small" variant="text">
                    Earnings
                  </Button>
                }
              >
                {e ? (
                  <DayBars bars={dayBars(e.days, 14, now)} />
                ) : (
                  <Typography sx={text.secondary}>Payouts are not kept by this console backend.</Typography>
                )}
              </Panel>
              {own && (
                <Panel
                  title="Nodes"
                  flush
                  actions={
                    <Button component={RouterLink} to="/provider/nodes" size="small" variant="text">
                      All nodes
                    </Button>
                  }
                >
                  <RowsTable<MachineRow>
                    rows={rows}
                    rowKey={(r) => r.id}
                    rowHeight={56}
                    empty="No machines yet."
                    onOpen={(r) => navigate(nodePath(r.id))}
                    columns={[
                      {
                        label: 'Node',
                        render: (r) => (
                          <>
                            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{r.name}</Typography>
                            <Typography sx={text.caption}>{r.hardware}</Typography>
                          </>
                        ),
                      },
                      { label: 'Status', render: (r) => <Status tone={r.status[0]}>{r.status[1]}</Status> },
                      {
                        label: 'Reported in, 30 days',
                        wideOnly: true,
                        render: (r) =>
                          r.reported ? (
                            <ReportStrip days={r.reported.days} since={r.reported.since} now={now} />
                          ) : (
                            <Typography sx={text.caption}>—</Typography>
                          ),
                      },
                      {
                        label: 'Last report',
                        align: 'right',
                        render: (r) => (
                          <Typography sx={{ fontSize: 13 }}>{r.lastReport ? ago(r.lastReport) : '—'}</Typography>
                        ),
                      },
                    ]}
                  />
                </Panel>
              )}
            </Box>

            <Panel title="Recent">
              <Recent earnings={e} invites={invites} />
            </Panel>
          </>
        )}
        {machines.error && !machines.data && <CouldNotRead what="your machines" error={machines.error} />}
      </Stack>
    </>
  );
}

function Recent({ earnings, invites }: { earnings: Earnings | null; invites: Parameters<typeof recent>[1] }) {
  const list = recent(earnings, invites);
  if (list.length === 0) return <Typography sx={text.secondary}>Nothing yet.</Typography>;
  return (
    <Stack component="ul" spacing={1} sx={{ margin: 0, paddingLeft: '18px' }}>
      {list.map((h) => (
        <Typography component="li" key={h.at + h.text} sx={{ fontSize: 14, color: 'text.secondary' }}>
          {h.text}, <span title={h.at}>{ago(h.at)}</span>
        </Typography>
      ))}
    </Stack>
  );
}

/** The backend's reads of the chain's payouts are old: newer payouts may be missing here. */
export function StaleRead({ minutes, at }: { minutes: number; at: string | null }) {
  return (
    <Alert severity="warning">
      {minutes < 0 || !at ? (
        <>
          <b>The cluster’s payouts have not been read from the chain yet.</b> Earnings show here once the console
          backend reads them.
        </>
      ) : (
        <>
          <b>Payouts were last read from the chain {minutesText(minutes)} ago</b> ({shortTime(at)}). Payouts since then
          may be missing here until the console backend reads the chain again.
        </>
      )}
    </Alert>
  );
}
