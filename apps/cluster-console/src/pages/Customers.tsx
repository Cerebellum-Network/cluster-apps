import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Download, Search } from '@mui/icons-material';
import { Alert, Button, InputAdornment, MenuItem, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { CustomersView } from '~/api/types';
import type { Column } from '~/components/ui';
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
  Pill,
  RowsTable,
  text,
} from '~/components/ui';
import { ago, compact, gibHours, num, percent, plural, usd, vcpuHours } from '~/format';
import { useAccounts, usePrices, useRegistered, type Accounts, type Registered } from '~/hooks/useAccounts';
import { useDeposits, type Deposit } from '~/hooks/useCustomer';
import { useView } from '~/hooks/useView';

import { cere, depositUsd, lastsFor, runwayDays, SHORT_RUNWAY_DAYS } from './customerModel';
import {
  buildCustomers,
  customersCsv,
  isActive,
  matches,
  nextSort,
  ownerKeys,
  pageOf,
  SERVICE_LABEL,
  services,
  sortCustomers,
  type Activity,
  type CustomerRow,
  type Service,
  type Sort,
  type SortKey,
} from './customersModel';

const PAGE_SIZE = 25;

/**
 * Customers (canvas e1, Dragon 2 T27): who uses the cluster's compute, and
 * how much, whatever the service. The console backend's GET /api/v1/customers
 * gives each customer bucket's use per service (sandboxes from the resource
 * manager's usage records, inference from the gateway's meters) and its owner
 * from the blockchain; the Payment Service names the owner (email, name,
 * plan) and prices the use (the cluster's unit prices, as the chain charges).
 * Registered accounts with no use are in the same table. Storage and delivery
 * per customer are said to be missing, not guessed.
 */
export function Customers() {
  const f = useFilters(['hours']);
  const hours = f.values.hours === '168' ? 168 : 24;
  const period = hours === 24 ? 'last 24 h' : 'last 7 days';
  const v = useView<CustomersView>('/customers', { hours }, 60_000);
  const d = v.data;
  const buckets = useMemo(() => d?.buckets ?? [], [d]);
  const keys = useMemo(() => ownerKeys(buckets), [buckets]);
  const acc = useAccounts(keys);
  const reg = useRegistered();
  const { prices, error: pricesError } = usePrices();
  const all = useMemo(
    () =>
      buildCustomers(
        buckets,
        // Only a read that answered says who is registered: a failed or pending one names no one unregistered.
        acc.state === 'ok' ? acc.accounts : null,
        reg.state === 'ok' ? reg.items : null,
        prices,
        acc.covered,
      ),
    [buckets, acc.state, acc.accounts, acc.covered, reg.state, reg.items, prices],
  );

  const [q, setQ] = useState('');
  const [activity, setActivity] = useState<Activity>('all');
  const [service, setService] = useState<Service | null>(null);
  const [sort, setSort] = useState<Sort>({ key: 'spend', dir: 'desc' });
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [q, activity, service, sort, hours]);
  const shown = useMemo(
    () =>
      sortCustomers(
        all.filter((r) => matches(r, { q, activity, service })),
        sort,
      ),
    [all, q, activity, service, sort],
  );
  const pg = pageOf(shown, page, PAGE_SIZE);
  const navigate = useNavigate();
  const { deposits, refresh: refreshDeposits } = useDeposits(
    useMemo(() => pg.rows.flatMap((r) => (r.registered ? [r.key] : [])), [pg.rows]),
  );
  const sortBy = (key: SortKey) => ({
    active: sort.key === key,
    dir: sort.dir,
    onSort: () => setSort((cur) => nextSort(cur, key)),
  });

  const active = all.filter(isActive);
  const idle = all.length - active.length;
  const sum = (f: (r: CustomerRow) => number) => active.reduce((s, r) => s + f(r), 0);
  const spend = prices ? sum((r) => r.spend?.total ?? 0) : null;
  const spendInf = sum((r) => r.spend?.inference ?? 0);
  const spendSbx = sum((r) => r.spend?.sandboxes ?? 0);
  const tokensIn = sum((r) => r.inference?.tokensIn ?? 0);
  const tokensOut = sum((r) => r.inference?.tokensOut ?? 0);
  const requests = sum((r) => r.inference?.requests ?? 0);
  const gpu = sum((r) => r.inference?.gpuUnits ?? 0);
  const cpuS = sum((r) => r.sandboxes?.billedCpuS ?? 0);
  const ramS = sum((r) => r.sandboxes?.billedRamGibS ?? 0);
  const newIn = reg.items.filter((a) => d && Date.parse(a.created_at) >= Date.parse(d.since)).length;

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Who uses the cluster’s compute, and how much, across its services."
        updatedAt={v.updatedAt}
        onRefresh={() => {
          v.refresh();
          refreshDeposits();
        }}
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
      {v.error && !d && <CouldNotRead error={v.error} what="customers" />}
      {!d && !v.error && <Loading />}
      {d && (
        <Stack spacing={2}>
          {d.missing.map((m) => (
            <CouldNotRead key={`${m.source}:${m.detail}`} error={m} what="part of this page" />
          ))}
          {d.missing.length > 0 && all.some((r) => r.account === null) && (
            <Alert severity="warning">
              Some buckets are listed as “Bucket N”: their owners could not be read, so one customer may show as several
              rows.
            </Alert>
          )}
          <Figures columns={4}>
            <Figure
              label={`Active customers, ${period}`}
              value={num(active.length, 0)}
              sub={
                reg.state === 'ok'
                  ? `of ${num(reg.items.length, 0)} registered${reg.capped ? '+' : ''} · ${num(newIn, 0)} new`
                  : `${num(buckets.length, 0)} buckets`
              }
            />
            <Figure
              label={`Spend at network prices, ${period}`}
              value={usd(spend)}
              sub={
                prices
                  ? `Inference ${usd(spendInf)} · Sandboxes ${usd(spendSbx)}`
                  : `Prices not read${pricesError ? `: ${pricesError.message}` : ''}`
              }
            />
            <Figure
              label={`Inference, ${period}`}
              value={`${compact(tokensIn + tokensOut)} tokens`}
              sub={`${compact(requests)} requests · ${num(gpu, 2)} GPU units`}
            />
            <Figure label={`Sandboxes, ${period}`} value={vcpuHours(cpuS)} sub={`${gibHours(ramS)} billed`} />
          </Figures>
          <Panel
            flush
            title="Every customer"
            subtitle={`${num(pg.total, 0)} of ${num(all.length, 0)} · ${num(active.length, 0)} active, ${num(idle, 0)} with no use ${period}`}
          >
            <Toolbar
              onCsv={() => downloadCsv(customersCsv(shown), hours)}
              csvRows={shown.length}
              q={q}
              setQ={setQ}
              activity={activity}
              setActivity={setActivity}
              service={service}
              setService={setService}
            />
            <RowsTable
              rows={pg.rows}
              rowKey={(r) => r.key}
              onOpen={(r) => navigate(`/customers/${encodeURIComponent(r.key)}${hours === 168 ? '?hours=168' : ''}`)}
              empty={
                all.length === 0
                  ? d.missing.length > 0
                    ? 'Usage could not be read.'
                    : 'No customer used the cluster’s compute in this period.'
                  : 'No customer matches the search and filters.'
              }
              columns={[
                { label: 'Customer', sort: sortBy('customer'), render: (r) => <Customer r={r} /> },
                { label: 'Plan', sort: sortBy('plan'), render: (r) => r.registered?.plan ?? '—' },
                {
                  label: 'Services',
                  render: (r) =>
                    isActive(r) ? (
                      <Stack direction="row" spacing={0.5}>
                        {services(r).map((s) => (
                          <Pill key={s} tone={s === 'inference' ? 'primary' : 'success'}>
                            {SERVICE_LABEL[s]}
                          </Pill>
                        ))}
                      </Stack>
                    ) : (
                      <Pill>No use</Pill>
                    ),
                },
                {
                  label: 'Spend',
                  align: 'right',
                  sort: sortBy('spend'),
                  render: (r) => (
                    <Box
                      title={
                        r.spend
                          ? `Inference ${usd(r.spend.inference)} · Sandboxes ${usd(r.spend.sandboxes)}`
                          : undefined
                      }
                    >
                      <b>{r.spend ? usd(r.spend.total) : '—'}</b>
                      {r.spend && r.spend.total > 0 && spend ? (
                        <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                          {r.spend.total / spend < 0.01 ? '<1%' : percent(r.spend.total, spend)}
                        </Typography>
                      ) : null}
                    </Box>
                  ),
                },
                {
                  label: 'Inference',
                  align: 'right',
                  sort: sortBy('tokens'),
                  title: 'Sorts by tokens',
                  render: (r) =>
                    r.inference ? (
                      <Box>
                        {compact(r.inference.tokensIn + r.inference.tokensOut)} tokens
                        <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                          {compact(r.inference.requests)} req · {num(r.inference.gpuUnits, 2)} GPU u
                        </Typography>
                      </Box>
                    ) : (
                      '—'
                    ),
                },
                {
                  label: 'Refused',
                  align: 'right',
                  sort: sortBy('refused'),
                  title: 'Inference requests refused with 429: at the customer’s limit, or with the model full',
                  render: (r) => <Refused r={r} />,
                },
                {
                  label: 'Sandboxes',
                  align: 'right',
                  sort: sortBy('cpu'),
                  title: 'Sorts by billed vCPU-hours',
                  render: (r) =>
                    r.sandboxes ? (
                      <Box>
                        {vcpuHours(r.sandboxes.billedCpuS)}
                        <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                          {gibHours(r.sandboxes.billedRamGibS)} ·{' '}
                          {plural(r.sandboxes.sandboxes, 'sandbox', 'sandboxes')}
                        </Typography>
                      </Box>
                    ) : (
                      '—'
                    ),
                },
                depositColumn(deposits, hours),
                {
                  label: 'Last active',
                  sort: sortBy('recent'),
                  render: (r) =>
                    r.lastActive
                      ? ago(r.lastActive)
                      : r.inference
                        ? `inference, ${period}`
                        : r.registered
                          ? `joined ${ago(r.registered.created_at)}`
                          : '—',
                },
              ]}
            />
            <Pager page={pg.page} pages={pg.pages} from={pg.from} to={pg.to} total={pg.total} onPage={setPage} />
          </Panel>
          <Box>
            <NotYet why="Storage and delivery per customer come from DAC's era reports per customer; the console backend does not read them per customer yet. Sandbox quotas per customer are not a limit anything holds yet.">
              storage and delivery per customer, and sandbox quotas per customer.
            </NotYet>
            <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 0.5 }}>
              Spend is the use priced at the cluster’s unit prices (GPU units, billed vCPU- and GiB-seconds), the way
              the chain charges: an estimate, not what a balance was charged. Inference has no time per request, so
              “last active” is a sandbox’s. A deposit is read from the Payment Service for the rows shown: what is left
              of the top-ups through it, at the price paid; it lasts as long as it covers this period’s spend.
              {d.unattributed &&
                ` The gateway metered ${compact(d.unattributed.requests)} requests (${num(d.unattributed.gpu_units, 2)} GPU units) past its per-bucket series cap, on no customer.`}{' '}
              A bucket belongs to one account, read from the blockchain. {namesNote(acc, reg)}
            </Typography>
          </Box>
        </Stack>
      )}
    </>
  );
}

function Toolbar(p: {
  onCsv: () => void;
  csvRows: number;
  q: string;
  setQ: (q: string) => void;
  activity: Activity;
  setActivity: (a: Activity) => void;
  service: Service | null;
  setService: (s: Service | null) => void;
}) {
  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={1.5}
      alignItems={{ md: 'center' }}
      sx={{ padding: '0 20px 14px' }}
    >
      <TextField
        size="small"
        placeholder="Email, name, key or bucket"
        value={p.q}
        onChange={(e) => p.setQ(e.target.value)}
        sx={{ minWidth: 260, flex: 1 }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <Search fontSize="small" />
            </InputAdornment>
          ),
        }}
        inputProps={{ 'aria-label': 'Search customers' }}
      />
      <ToggleButtonGroup
        size="small"
        exclusive
        value={p.activity}
        onChange={(_, val: Activity | null) => val && p.setActivity(val)}
        aria-label="Activity"
      >
        <ToggleButton value="all">All</ToggleButton>
        <ToggleButton value="active">Active</ToggleButton>
        <ToggleButton value="idle">No use</ToggleButton>
      </ToggleButtonGroup>
      <TextField
        select
        size="small"
        label="Service"
        value={p.service ?? ''}
        onChange={(e) => p.setService((e.target.value || null) as Service | null)}
        sx={{ minWidth: 140 }}
      >
        <MenuItem value="">Any</MenuItem>
        <MenuItem value="inference">{SERVICE_LABEL.inference}</MenuItem>
        <MenuItem value="sandboxes">{SERVICE_LABEL.sandboxes}</MenuItem>
      </TextField>
      <Button
        size="small"
        variant="outlined"
        startIcon={<Download />}
        disabled={!p.csvRows}
        onClick={p.onCsv}
        title={`The ${p.csvRows} customers shown, every page, as CSV`}
      >
        CSV
      </Button>
    </Stack>
  );
}

function Pager({
  page,
  pages,
  from,
  to,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (pages <= 1)
    return total ? (
      <Typography sx={{ ...text.caption, padding: '10px 20px' }}>Click a customer to open.</Typography>
    ) : null;
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ padding: '10px 20px' }}>
      <Typography sx={{ ...text.caption }}>
        {num(from, 0)}–{num(to, 0)} of {num(total, 0)} · click a customer to open
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        <Button size="small" variant="outlined" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Typography sx={{ ...text.caption }}>
          Page {page + 1} of {pages}
        </Typography>
        <Button size="small" variant="outlined" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </Stack>
    </Stack>
  );
}

/** Inference refused with 429, and under it the peak at once; a warning when any was refused at the limit. */
function Refused({ r }: { r: CustomerRow }) {
  const i = r.inference;
  if (!i) return <>—</>;
  const refused = i.refusedAtLimit + i.refusedModelFull;
  return (
    <Box
      title={`${num(i.refusedAtLimit, 0)} at the customer’s limit · ${num(i.refusedModelFull, 0)} with the model full · peak ${num(i.peakInFlight, 0)} at once`}
    >
      {i.refusedAtLimit > 0 ? <Pill tone="warning">{compact(refused)}</Pill> : refused > 0 ? compact(refused) : '0'}
      <Typography sx={{ ...text.caption, color: color.textTertiary }}>peak {num(i.peakInFlight, 0)} at once</Typography>
    </Box>
  );
}

/** Saves the CSV in the browser: nothing is sent anywhere. */
function downloadCsv(csv: string, hours: number) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `customers-${hours === 168 ? '7d' : '24h'}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The customer's name, and under it what else names it. */
function Customer({ r }: { r: CustomerRow }) {
  return (
    <Box title={r.account ? `0x${r.account}` : undefined}>
      <b>{r.label}</b>
      {(r.detail || r.unregistered) && (
        <Typography sx={{ ...text.caption, color: color.textTertiary }}>
          {r.unregistered ? 'not registered in the Developer Console' : r.detail}
        </Typography>
      )}
    </Box>
  );
}

/** The deposit column: dollars left, and how long they last at this period's spend. */
function depositColumn(deposits: Map<string, Deposit>, hours: number): Column<CustomerRow> {
  return {
    label: 'Deposit',
    align: 'right',
    title: 'Read for the rows shown; not sortable',
    render: (r) => <DepositCell d={r.registered ? deposits.get(r.key) : undefined} r={r} hours={hours} />,
  };
}

function DepositCell({ d, r, hours }: { d: Deposit | undefined; r: CustomerRow; hours: number }) {
  if (!r.registered) return <>—</>;
  if (!d) return <Typography sx={{ ...text.caption, color: color.textTertiary }}>reading…</Typography>;
  if ('error' in d)
    return (
      <Typography title={d.error.message} sx={{ ...text.caption, color: color.textTertiary }}>
        not read
      </Typography>
    );
  if (!d.balance) return <>—</>;
  const direct = cere(d.balance.direct_planck);
  const days = runwayDays(d.balance, r.spend?.total, hours);
  return (
    <Box>
      <b>{usd(depositUsd(d.balance))}</b>
      {direct > 0 && (
        <Typography sx={{ ...text.caption, color: color.textTertiary }}>+ {num(direct, 2)} CERE</Typography>
      )}
      {days !== null &&
        (days < SHORT_RUNWAY_DAYS ? (
          <Box sx={{ marginTop: 0.25 }}>
            <Pill tone="warning">{lastsFor(days)}</Pill>
          </Box>
        ) : (
          <Typography sx={{ ...text.caption, color: color.textTertiary }}>{lastsFor(days)}</Typography>
        ))}
    </Box>
  );
}

/** Where the names come from, and why they are missing when they are. */
function namesNote(a: Accounts, reg: Registered): string {
  switch (a.state) {
    case 'off':
      return 'Emails are not shown: this console has no Payment Service configured (paymentUrl).';
    case 'no-token':
      return 'Emails are not shown: the wallet gave no Payment Service access at sign-in, or it expired. Sign in again to see them.';
    case 'error':
      return `Emails could not be read from the Payment Service: ${a.error?.message ?? 'unknown error'}.`;
    default:
      if (reg.state === 'error')
        return `Accounts with no use could not be listed: ${reg.error?.message ?? 'unknown error'}.`;
      return `Emails, names and plans are the ones the accounts have in the Developer Console.${reg.capped ? ' Only the newest 2,000 registered accounts are listed.' : ''}`;
  }
}
