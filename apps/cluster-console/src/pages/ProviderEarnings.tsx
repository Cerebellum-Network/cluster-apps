import { useEffect, useState } from 'react';
import { Link as RouterLink, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, ToggleButton, ToggleButtonGroup } from '@mui/material';

import { earningsApi, type EarnedDay, type EarnedEra } from '~/api/earnings';
import { feeShares, useChain, type FeeShares } from '~/chain/useChain';
import type { ShellContext } from '~/components/Shell';
import {
  CouldNotRead,
  Facts,
  Figure,
  Figures,
  LoadMore,
  Loading,
  Mono,
  PageHeader,
  Panel,
  Pill,
  RowsTable,
  text,
} from '~/components/ui';
import { ago, shortKey, shortTime } from '~/format';
import { useSession } from '~/session/SessionProvider';

import { StaleRead, useEarnings } from './ProviderOverview';
import {
  cereText,
  everyText,
  minutesText,
  notKnown,
  payEveryMinutes,
  payoutsLate,
  readStale,
  shareText,
  shortfall,
  withOlder,
} from './providerModel';
import { Alert } from '@mui/material';

const PERIODS = [7, 30, 90] as const;
/** Rows shown at first and added by each "Show more". */
const PAGE = 10;
/** Eras asked of the backend per page. */
const ERAS_PAGE = 20;

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/**
 * What the cluster's payouts paid the provider account: per day, per era, and
 * how it is paid. Every amount is a Rewarded event on the blockchain; the era
 * number finds it there.
 */
export function ProviderEarnings() {
  const { info, api } = useSession();
  const { provider } = useOutletContext<ShellContext>();
  const own = !provider || provider.self;
  const account = own ? (info?.account ?? '') : provider.account;
  const providerArg = own ? null : provider.account;
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const earnings = useEarnings(days, providerArg);
  const e = earnings.data;
  const shares = useFeeShares(info?.cluster.id);

  // Both tables start short and grow by PAGE. Days are all here already; eras
  // past the newest come from the backend a page at a time.
  const [daysShown, setDaysShown] = useState(PAGE);
  const [erasShown, setErasShown] = useState(PAGE);
  const [loaded, setLoaded] = useState<EarnedEra[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  useEffect(() => {
    setDaysShown(PAGE);
    setErasShown(PAGE);
    setLoaded([]);
    setOlderMore(null);
    setOlderError(null);
  }, [days, providerArg]);

  const header = (
    <PageHeader
      title="Earnings"
      subtitle="What this cluster’s payouts paid to your wallet. CERE, as the blockchain records it."
      actions={
        <ToggleButtonGroup
          size="small"
          exclusive
          value={days}
          aria-label="Period"
          onChange={(_, v: (typeof PERIODS)[number] | null) => v && setDays(v)}
        >
          {PERIODS.map((p) => (
            <ToggleButton key={p} value={p} sx={{ textTransform: 'none', px: 1.5 }}>
              {p} days
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      }
      updatedAt={earnings.updatedAt}
      onRefresh={earnings.refresh}
      refreshing={earnings.loading}
    />
  );

  if (earnings.loading && !e && !earnings.error) return <Loading />;
  if (earnings.error && !e)
    return (
      <>
        {header}
        <CouldNotRead what="your earnings" error={earnings.error.message} />
      </>
    );
  if (!e)
    return (
      <>
        {header}
        <Panel>
          <Typography sx={text.secondary}>
            This console backend does not keep the cluster’s payouts, so there are no earnings to show.
          </Typography>
        </Panel>
      </>
    );

  const now = Date.now();
  const short = shortfall(e);
  const every = payEveryMinutes(e.eras);
  const unknown = notKnown(e, days, now);
  const stale = readStale(e, now);
  // A cluster that seems quiet while our reads are old is our gap, not the cluster's.
  const late = stale === null ? payoutsLate(e.last_paid, every, now) : null;
  const anyShort = e.days.some((d) => shortfall(d) !== '0');
  const byDay = [...e.days].reverse();
  const eras = withOlder(e.eras, loaded);
  // More eras exist past those listed: the backend said so, or before any
  // page was asked, the window counts more than the summary lists.
  const erasRemain = olderMore ?? e.eras_in_window > e.eras.length;
  const moreEras = async () => {
    const next = erasShown + PAGE;
    setErasShown(next);
    if (next <= eras.length || !erasRemain) return;
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await earningsApi(api).eras(days, eras[eras.length - 1].era, ERAS_PAGE, providerArg);
      setLoaded([...eras, ...page.eras]);
      setOlderMore(page.more);
    } catch (err) {
      setErasShown(erasShown);
      setOlderError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  return (
    <>
      {header}
      <Stack spacing={2}>
        {stale !== null && <StaleRead minutes={stale} at={e.last_read_at} />}
        {unknown && e.eras_in_window > 0 && (
          <Alert severity="info">
            <b>Not known yet.</b> {unknown}
          </Alert>
        )}
        {late !== null && every && (
          <Alert severity="warning">
            <b>The cluster has not paid an era for {minutesText(late)}.</b> Before that it paid {everyText(every)}; its
            last payout was era {e.last_paid?.era}.
          </Alert>
        )}
        {e.eras_in_window === 0 ? (
          <Panel>
            <Stack spacing={1.25} alignItems="flex-start" sx={{ padding: '18px 4px' }}>
              <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700 }}>
                {unknown ? 'Not known yet' : `Nothing earned in the last ${days} days`}
              </Typography>
              <Typography sx={{ ...text.secondary, maxWidth: 560 }}>
                {unknown
                  ? `${unknown} Your earnings show here once they are read.`
                  : e.last_paid
                    ? `Earnings show here once an era pays your nodes: their work is verified, then paid when the era’s payout finishes. The cluster last paid era ${e.last_paid.era}${e.last_paid.paid_at ? `, ${ago(e.last_paid.paid_at)}` : ''}, and it paid nothing to this wallet.`
                    : 'This cluster has not paid any era yet, so there is nothing to show.'}
              </Typography>
              {own && (
                <Button component={RouterLink} to="/provider/nodes" variant="outlined" size="small">
                  See your nodes
                </Button>
              )}
            </Stack>
          </Panel>
        ) : (
          <>
            <Figures columns={3}>
              <Figure
                label={`Earned, ${days} days`}
                value={cereText(e.rewarded)}
                unit="CERE"
                sub={`${e.eras_in_window.toLocaleString('en-US')} ${e.eras_in_window === 1 ? 'era' : 'eras'} paid`}
              />
              <Figure
                label="Last payout"
                value={e.eras[0] ? cereText(e.eras[0].rewarded) : '—'}
                unit={e.eras[0] ? 'CERE' : undefined}
                sub={
                  e.eras[0]
                    ? `Era ${e.eras[0].era}${e.eras[0].paid_at ? `, ${ago(e.eras[0].paid_at)}` : ''}`
                    : undefined
                }
              />
              {short === '0' && unknown ? (
                <Figure
                  label="Paid in full"
                  value="Not known yet"
                  sub={
                    e.unread_eras > 0
                      ? `${e.unread_eras.toLocaleString('en-US')} ${e.unread_eras === 1 ? 'era is' : 'eras are'} not read yet`
                      : 'Older payouts are still being read'
                  }
                />
              ) : short !== '0' ? (
                <Figure
                  label="Not paid in full"
                  value={cereText(short)}
                  unit="CERE"
                  sub="Less than the payouts meant to pay you: the cluster’s pool fell short"
                />
              ) : (
                <Figure
                  label="Paid in full"
                  value="Every era"
                  sub={`Each payout paid what it meant to${every ? `; paid ${everyText(every)}` : ''}`}
                />
              )}
            </Figures>

            <Box
              sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1fr)' } }}
            >
              <Panel
                title="By day"
                subtitle={`CERE, last ${days} days, UTC. Days with no payout are left out.${byDay.length > daysShown ? ` Showing ${daysShown} of ${byDay.length}.` : ''}`}
                flush
              >
                <RowsTable<EarnedDay>
                  rows={byDay.slice(0, daysShown)}
                  rowKey={(d) => d.day}
                  empty="No payouts in this period."
                  columns={[
                    { label: 'Day', render: (d) => <Typography sx={{ fontSize: 13 }}>{dayLabel(d.day)}</Typography> },
                    { label: 'Eras', align: 'right', render: (d) => d.eras },
                    {
                      label: 'Paid',
                      align: 'right',
                      render: (d) => (
                        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{cereText(d.rewarded)}</Typography>
                      ),
                    },
                    ...(anyShort
                      ? [
                          {
                            label: 'Short',
                            align: 'right' as const,
                            title: 'What the payouts meant to pay but did not',
                            render: (d: EarnedDay) => (shortfall(d) === '0' ? '—' : cereText(shortfall(d))),
                          },
                        ]
                      : []),
                  ]}
                />
                <LoadMore
                  cursor={byDay.length > daysShown ? 'more' : null}
                  onMore={() => setDaysShown(daysShown + PAGE)}
                />
              </Panel>
              <Panel
                title="Latest payouts"
                subtitle={`Each is a Rewarded event of its era on the blockchain. Showing ${Math.min(erasShown, eras.length)} of ${e.eras_in_window.toLocaleString('en-US')}.`}
                flush
              >
                <RowsTable<EarnedEra>
                  rows={eras.slice(0, erasShown)}
                  rowKey={(r) => String(r.era)}
                  columns={[
                    { label: 'Era', render: (r) => <Mono>{r.era}</Mono> },
                    {
                      label: 'Paid',
                      render: (r) => (
                        <Typography sx={{ fontSize: 13 }}>{r.paid_at ? shortTime(r.paid_at) : '—'}</Typography>
                      ),
                    },
                    {
                      label: 'Amount',
                      align: 'right',
                      render: (r) => (
                        <Stack direction="row" spacing={1} justifyContent="flex-end" alignItems="center">
                          {shortfall(r) !== '0' && (
                            <Pill tone="warning" title={`Meant to pay ${cereText(r.expected)} CERE`}>
                              short
                            </Pill>
                          )}
                          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{cereText(r.rewarded)} CERE</Typography>
                        </Stack>
                      ),
                    },
                  ]}
                />
                {olderError && (
                  <Typography sx={{ ...text.caption, color: 'error.main', px: 2, pt: 1.5 }}>
                    Could not read older payouts: {olderError}
                  </Typography>
                )}
                <LoadMore
                  cursor={erasShown < eras.length || erasRemain ? 'more' : null}
                  onMore={() => void moreEras()}
                  loading={loadingOlder}
                />
              </Panel>
            </Box>
          </>
        )}

        <Panel title="How you are paid">
          <Facts
            items={[
              ['Currency', 'CERE'],
              ['Paid to', <Mono key="a">{shortKey(account, 8, 6)}</Mono>],
              [
                'When',
                every
                  ? `At the end of each era, once its work is verified: ${everyText(every)} lately`
                  : 'At the end of each era, once its work is verified',
              ],
              ['Taken first', <SharesText key="s" shares={shares} />],
              [
                'Who is paid',
                'The account that registered the node. The blockchain pays the account, not each node; My nodes splits it between your nodes by what each one’s work was worth.',
              ],
            ]}
          />
        </Panel>
      </Stack>
    </>
  );
}

/** The cluster's fee shares, read from the chain once per cluster: undefined while reading, null when it cannot say. */
function useFeeShares(cluster: string | undefined): FeeShares | null | undefined {
  const chain = useChain();
  const [shares, setShares] = useState<FeeShares | null | undefined>(undefined);
  useEffect(() => {
    if (!chain.api || !cluster) return;
    let live = true;
    feeShares(chain.api, cluster)
      .then((s) => live && setShares(s))
      .catch(() => live && setShares(null));
    return () => {
      live = false;
    };
  }, [chain.api, cluster]);
  return chain.error && shares === undefined ? null : shares;
}

function SharesText({ shares }: { shares: FeeShares | null | undefined }) {
  if (shares === undefined) return <>Reading from the blockchain…</>;
  if (shares === null) return <>Not known: the blockchain could not be read.</>;
  return (
    <>
      Of what customers pay for each era, {shareText(shares.clusterReserve)} goes to the cluster’s reserve,{' '}
      {shareText(shares.validators)} to validators and {shareText(shares.treasury)} to the treasury. The rest is split
      between the providers by their nodes’ work, so what you are paid is your part of that rest.
    </>
  );
}
