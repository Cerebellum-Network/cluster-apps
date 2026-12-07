import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useMemo } from 'react';

import type { UsageView } from '~/api/types';
import { RankedBars } from '~/components/charts';
import { useFilters } from '~/components/Filters';
import {
  color,
  CouldNotRead,
  Figure,
  Figures,
  Loading,
  NotYet,
  PageHeader,
  Panel,
  RowsTable,
  text,
} from '~/components/ui';
import { ago, gibHours, num, percent, shortKey, vcpuHours } from '~/format';
import type { AdminAccount } from '~/api/accounts';
import { useAccountList, useAccounts, type Accounts } from '~/hooks/useAccounts';
import { useView } from '~/hooks/useView';

import { groupCustomers, ownerKeys, type CustomerRow } from './customersModel';

/**
 * Customers (canvas e1, Dragon 2 T27): who uses the cluster and how much.
 * Today's source is the sandbox service's usage records, per customer bucket,
 * grouped by the bucket's owner (the console backend reads it from the
 * blockchain) and named by the owner's email from the Payment Service;
 * storage, delivery and inference per customer and deposits are said to be
 * missing, not guessed.
 */
export function Customers() {
  const f = useFilters(['hours']);
  const hours = f.values.hours === '168' ? 168 : 24;
  const v = useView<UsageView>('/usage', { hours }, 60_000);
  const d = v.data;
  const period = hours === 24 ? 'last 24 h' : 'last 7 days';
  const total = d?.totals.billed_cpu_s ?? 0;
  const byBucket = useMemo(() => d?.by_bucket ?? [], [d]);
  const keys = useMemo(() => ownerKeys(byBucket), [byBucket]);
  const acc = useAccounts(keys);
  const rows = useMemo(() => groupCustomers(byBucket, acc.accounts), [byBucket, acc.accounts]);
  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Customers that used the cluster’s sandboxes, by what they were billed."
        updatedAt={v.updatedAt}
        onRefresh={v.refresh}
        refreshing={v.loading}
        actions={
          <ToggleButtonGroup
            size="small"
            exclusive
            value={`${hours}`}
            onChange={(_, val) => val && f.set('hours', val === '24' ? '' : val)}
            aria-label="Period"
          >
            <ToggleButton value="24">24 h</ToggleButton>
            <ToggleButton value="168">7 days</ToggleButton>
          </ToggleButtonGroup>
        }
      />
      {v.error && !d && <CouldNotRead error={v.error} what="usage" />}
      {!d && !v.error && <Loading />}
      {d && (
        <Stack spacing={2}>
          <Figures columns={3}>
            <Figure
              label={`Customers, ${period}`}
              value={num(rows.length, 0)}
              sub={`${num(d.by_bucket.length, 0)} buckets ran ${num(d.sandboxes, 0)} sandboxes`}
            />
            <Figure
              label={`Billed, ${period}`}
              value={vcpuHours(d.totals.billed_cpu_s)}
              sub={gibHours(d.totals.billed_ram_gib_s)}
            />
            <Figure
              label="Largest customer"
              value={rows[0] ? rows[0].label : '—'}
              sub={
                rows[0] ? `${percent(rows[0].billed_cpu_s, total)} of billed vCPU-hours` : 'No usage in this period.'
              }
            />
          </Figures>
          <Box
            sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 2fr)' }, gap: 2 }}
          >
            <Panel title="Share of billed vCPU-hours">
              <RankedBars
                rows={rows.slice(0, 8).map((r) => ({
                  key: r.key,
                  label: r.label,
                  value: r.billed_cpu_s,
                  display: vcpuHours(r.billed_cpu_s),
                  title: `${r.label}: ${vcpuHours(r.billed_cpu_s)} billed`,
                }))}
                empty="No customer used sandboxes in this period."
              />
            </Panel>
            <Panel flush title="Every customer">
              <RowsTable
                rows={rows}
                rowKey={(r) => r.key}
                empty="No customer used sandboxes in this period."
                columns={[
                  { label: 'Customer', render: (r) => <Customer r={r} /> },
                  { label: 'Buckets', render: (r) => r.buckets.join(', ') },
                  { label: 'Sandboxes', align: 'right', render: (b) => num(b.sandboxes, 0) },
                  {
                    label: 'Billed vCPU-h',
                    align: 'right',
                    render: (b) => vcpuHours(b.billed_cpu_s).replace(' vCPU-h', ''),
                  },
                  {
                    label: 'Billed GiB-h',
                    align: 'right',
                    render: (b) => gibHours(b.billed_ram_gib_s).replace(' GiB-h', ''),
                  },
                  {
                    label: 'Measured vCPU-h',
                    align: 'right',
                    render: (b) => vcpuHours(b.cpu_s).replace(' vCPU-h', ''),
                  },
                  { label: 'Share', align: 'right', render: (b) => percent(b.billed_cpu_s, total) },
                  { label: 'Last active', render: (b) => ago(b.last_active) },
                ]}
              />
            </Panel>
          </Box>
          <NoUsage used={keys} period={period} />
          <Box>
            <NotYet why="Storage and delivery per customer come from DAC's era reports per customer; inference from the gateway's per-bucket metrics; deposits from the cluster's deposit contract. The console backend reads none of them per customer yet.">
              storage, delivery and inference per customer, and deposits.
            </NotYet>
            <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 0.5 }}>
              A bucket belongs to one account, read from the blockchain. {namesNote(acc)}
            </Typography>
          </Box>
        </Stack>
      )}
    </>
  );
}

/** The customer's name, and under it what else names it. */
function Customer({ r }: { r: CustomerRow }) {
  return (
    <Box title={r.account ? `0x${r.account}` : undefined}>
      <b>{r.label}</b>
      {(r.detail || r.registered === false) && (
        <Typography sx={{ ...text.caption, color: color.textTertiary }}>
          {r.registered === false ? 'not registered in the Developer Console' : r.detail}
        </Typography>
      )}
    </Box>
  );
}

/** Where the names come from, and why they are missing when they are. */
function namesNote(a: Accounts): string {
  switch (a.state) {
    case 'off':
      return 'Emails are not shown: this console has no Payment Service configured (paymentUrl).';
    case 'no-token':
      return 'Emails are not shown: the wallet gave no Payment Service access at sign-in, or it expired. Sign in again to see them.';
    case 'error':
      return `Emails could not be read from the Payment Service: ${a.error?.message ?? 'unknown error'}.`;
    default:
      return 'Emails and names are the ones the accounts registered with in the Developer Console.';
  }
}

/**
 * The registered accounts with no sandbox use in the period: new customers,
 * and those that stopped. Read from the Payment Service a page at a time,
 * newest first; shown only when the service can be read (the note under the
 * page says why it cannot).
 */
function NoUsage({ used, period }: { used: string[]; period: string }) {
  const list = useAccountList();
  const rows = useMemo(() => {
    const seen = new Set(used);
    return list.items.filter((a) => !seen.has(a.account.toLowerCase()));
  }, [list.items, used]);
  if (list.state === 'off' || list.state === 'no-token') return null;
  if (list.state === 'error' && !list.items.length) {
    return (
      <Panel title="Registered, no sandbox use">
        <Typography sx={{ ...text.caption, color: color.textSecondary }}>
          The Payment Service’s accounts could not be read: {list.error?.message ?? 'unknown error'}.
        </Typography>
      </Panel>
    );
  }
  return (
    <Panel
      flush
      title="Registered, no sandbox use"
      subtitle={`Accounts registered in the Developer Console that ran no sandbox, ${period}: new customers and those that stopped. Newest first; ${num(list.items.length, 0)} accounts read${list.more ? ' so far' : ''}.`}
      actions={
        list.more ? (
          <Button size="small" variant="text" onClick={list.loadMore} disabled={list.state === 'loading'}>
            Show more
          </Button>
        ) : undefined
      }
    >
      <RowsTable
        rows={rows}
        rowKey={(a) => a.account}
        empty={list.state === 'loading' ? 'Reading the accounts…' : 'Every account read used sandboxes in this period.'}
        columns={[
          { label: 'Customer', render: (a) => <Registered a={a} /> },
          { label: 'Plan', render: (a) => a.plan },
          { label: 'Status', render: (a) => a.status },
          { label: 'Registered', render: (a) => ago(a.created_at) },
        ]}
      />
    </Panel>
  );
}

function Registered({ a }: { a: AdminAccount }) {
  const label = a.email || a.name || shortKey(a.account);
  const detail = a.email ? (a.name ?? shortKey(a.account)) : a.name ? shortKey(a.account) : null;
  return (
    <Box title={`0x${a.account}`}>
      <b>{label}</b>
      {detail && <Typography sx={{ ...text.caption, color: color.textTertiary }}>{detail}</Typography>}
    </Box>
  );
}
