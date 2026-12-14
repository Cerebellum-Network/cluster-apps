import { useState } from 'react';
import { Link as RouterLink, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { EarnedDay, EarnedEra } from '~/api/earnings';
import type { ShellContext } from '~/components/Shell';
import {
  CouldNotRead,
  Facts,
  Figure,
  Figures,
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

import { useEarnings } from './ProviderOverview';
import { cereText, everyText, minutesText, payEveryMinutes, payoutsLate, shortfall } from './providerModel';
import { Alert } from '@mui/material';

const PERIODS = [7, 30, 90] as const;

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
  const { info } = useSession();
  const { provider } = useOutletContext<ShellContext>();
  const own = !provider || provider.self;
  const account = own ? (info?.account ?? '') : provider.account;
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const earnings = useEarnings(days, own ? null : provider.account);
  const e = earnings.data;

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

  const short = shortfall(e);
  const every = payEveryMinutes(e.eras);
  const late = payoutsLate(e.last_paid, every, Date.now());
  const anyShort = e.days.some((d) => shortfall(d) !== '0');
  const byDay = [...e.days].reverse();

  return (
    <>
      {header}
      <Stack spacing={2}>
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
                Nothing earned in the last {days} days
              </Typography>
              <Typography sx={{ ...text.secondary, maxWidth: 560 }}>
                {e.last_paid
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
                sub={`${e.eras_in_window.toLocaleString('en-US')} eras paid`}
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
              {short !== '0' ? (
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
              <Panel title="By day" subtitle={`CERE, last ${days} days, UTC. Days with no payout are left out.`} flush>
                <RowsTable<EarnedDay>
                  rows={byDay}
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
              </Panel>
              <Panel
                title="Latest payouts"
                subtitle={
                  e.eras_in_window > e.eras.length
                    ? `The newest ${e.eras.length} of ${e.eras_in_window.toLocaleString('en-US')}. Each is a Rewarded event of its era on the blockchain.`
                    : 'Each is a Rewarded event of its era on the blockchain.'
                }
                flush
              >
                <RowsTable<EarnedEra>
                  rows={e.eras}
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
              [
                'Who is paid',
                'The account that registered the node. The blockchain pays the account, not each node, so earnings are not split by node.',
              ],
            ]}
          />
        </Panel>
      </Stack>
    </>
  );
}
