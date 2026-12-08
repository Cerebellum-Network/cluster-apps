import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ArrowBack } from '@mui/icons-material';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';

import type { AdminAccount } from '~/api/accounts';
import { PaymentError } from '~/api/payment';
import { plansApi, type AdminPlan } from '~/api/plans';
import { assignPlan, clearLimits, explain, putLimits, type CustomerAccount } from '~/api/customer';
import type { CustomerBucket, CustomersView } from '~/api/types';
import { useFilters } from '~/components/Filters';
import {
  color,
  CouldNotRead,
  Figure,
  Figures,
  Loading,
  Mono,
  NotYet,
  PageHeader,
  Panel,
  Pill,
  RowsTable,
  text,
  type Tone,
} from '~/components/ui';
import { ago, compact, gibHours, num, plural, shortKey, time, usd, vcpuHours } from '~/format';
import { usePrices } from '~/hooks/useAccounts';
import { useCustomer, useTransactions, type Customer } from '~/hooks/useCustomer';
import { usePaymentApi } from '~/hooks/usePaymentApi';
import { useView } from '~/hooks/useView';

import {
  cere,
  depositUsd,
  draftOf,
  lastsFor,
  limitRows,
  NO_LIMIT,
  idempotencyFor,
  ownFrom,
  planChangeError,
  planLine,
  runwayDays,
  SHORT_RUNWAY_DAYS,
  TX_LABEL,
  txAmount,
  txDetails,
} from './customerModel';
import { buildCustomers, decodeKey } from './customersModel';

const HEX_KEY = /^[0-9a-f]{64}$/;

/**
 * One customer (canvas "One customer", Dragon 2 T27): who it is, its plan and
 * deposit, its limits (the plan's, its own, and what applies; the manager
 * sets its own here), its use per bucket in the period, and its transactions.
 * The use is the console backend's GET /api/v1/customers; the rest is the
 * Payment Service's, read and changed with the manager's delegation token.
 */
export function CustomerPage() {
  const key = decodeKey(useParams().key ?? '').toLowerCase();
  const account = HEX_KEY.test(key) ? key : null;
  const f = useFilters(['hours']);
  const hours = f.values.hours === '168' ? 168 : 24;
  const period = hours === 24 ? 'last 24 h' : 'last 7 days';
  const v = useView<CustomersView>('/customers', { hours }, 60_000);
  const c = useCustomer(account);
  const pay = usePaymentApi();
  const { prices } = usePrices();

  const buckets = useMemo(() => (v.data?.buckets ?? []).filter((b) => ownerKey(b) === key), [v.data, key]);
  const row = useMemo(() => {
    const reg: AdminAccount[] | null = c.account ? [summary(c.account)] : c.state === 'ok' ? [] : null;
    return buildCustomers(buckets, null, reg, prices).find((r) => r.key === key) ?? null;
  }, [buckets, c.account, c.state, prices, key]);

  const label = row?.label ?? (account ? shortKey(account) : key.replace(/^bucket:/, 'Bucket '));
  const a = c.account;
  const bal = a?.balance ?? null;
  const days = runwayDays(bal, row?.spend?.total, hours);
  const direct = bal ? cere(bal.direct_planck) : 0;

  return (
    <>
      <Button
        component={RouterLink}
        to={`/customers${hours === 168 ? '?hours=168' : ''}`}
        size="small"
        startIcon={<ArrowBack fontSize="small" />}
        sx={{ marginBottom: 1, marginLeft: -1 }}
      >
        Customers
      </Button>
      <PageHeader
        title={label}
        subtitle={
          <>
            {[
              a?.email && a.name ? a.name : null,
              account ? `0x${shortKey(account)}` : 'owner not read from the blockchain',
              plural(buckets.length, 'bucket') + ` used ${period}`,
              a ? null : c.state === 'ok' && account ? 'not registered in the Developer Console' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            {a && a.status !== 'active' && (
              <Box component="span" sx={{ marginLeft: 1 }}>
                <Pill tone="danger">{a.status}</Pill>
              </Box>
            )}
          </>
        }
        updatedAt={v.updatedAt}
        onRefresh={() => {
          v.refresh();
          c.reload();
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
      <Stack spacing={2}>
        {v.error && !v.data && <CouldNotRead error={v.error} what="this customer’s use" />}
        {c.state === 'error' && c.error && (
          <CouldNotRead error={{ source: 'the Payment Service', detail: c.error.message }} what="this customer" />
        )}
        {c.limitsError && (
          <CouldNotRead error={{ source: 'the Payment Service', detail: c.limitsError.message }} what="the limits" />
        )}
        {(pay.state === 'off' || pay.state === 'no-token') && (
          <Alert severity="info">
            {pay.state === 'off'
              ? 'This console has no Payment Service configured (paymentUrl): no plan, deposit, limits or transactions.'
              : 'The wallet gave no Payment Service access at sign-in, or it expired: sign in again to see the plan, deposit, limits and transactions.'}
          </Alert>
        )}
        <Figures columns={4}>
          <Figure
            label="Plan"
            value={a ? (a.plan_terms?.name ?? a.plan) : '—'}
            sub={a ? planSub(a) : account ? 'not registered' : '—'}
          >
            {a && account && pay.state === 'ok' && <ChangePlan c={c} account={account} current={a} />}
          </Figure>
          <Figure
            label="Deposit"
            value={bal ? usd(depositUsd(bal)) : '—'}
            sub={
              bal ? (
                <>
                  {direct > 0 && `+ ${num(direct, 2)} CERE put on directly · `}
                  {days === null ? (
                    direct > 0 ? (
                      'how long it lasts needs the CERE in dollars, not read here'
                    ) : (
                      `no spend ${period} to say how long it lasts`
                    )
                  ) : (
                    <Box
                      component="span"
                      sx={days < SHORT_RUNWAY_DAYS ? { color: color.warning, fontWeight: 600 } : {}}
                    >
                      {lastsFor(days)} at the spend of the {period}
                    </Box>
                  )}
                </>
              ) : a ? (
                'the Payment Service could not read the chain'
              ) : (
                '—'
              )
            }
          />
          <Figure
            label={`Spend at network prices, ${period}`}
            value={row?.spend ? usd(row.spend.total) : '—'}
            sub={
              row?.spend
                ? `Inference ${usd(row.spend.inference)} · Sandboxes ${usd(row.spend.sandboxes)}`
                : 'not priced'
            }
          />
          <Figure
            label={`Use, ${period}`}
            value={row?.inference ? `${compact(row.inference.tokensIn + row.inference.tokensOut)} tokens` : '—'}
            sub={
              <>
                {row?.sandboxes
                  ? `${vcpuHours(row.sandboxes.billedCpuS)} · ${gibHours(row.sandboxes.billedRamGibS)} in sandboxes`
                  : 'no sandboxes'}
                {row?.inference && (
                  <Box component="span" sx={{ display: 'block' }}>
                    inference peak {num(row.inference.peakInFlight, 0)} at once in a bucket ·{' '}
                    <Box
                      component="span"
                      sx={row.inference.refusedAtLimit > 0 ? { color: color.warning, fontWeight: 600 } : {}}
                    >
                      {num(row.inference.refusedAtLimit, 0)} refused at the limit
                    </Box>
                    {row.inference.refusedModelFull > 0 &&
                      `, ${num(row.inference.refusedModelFull, 0)} with the model full`}
                  </Box>
                )}
              </>
            }
          />
        </Figures>

        {c.state === 'loading' && account && <Loading label="Reading the account…" />}
        {c.limits && <LimitsPanel c={c} account={account!} planName={a?.plan_terms?.name ?? c.limits.plan} />}

        <Panel flush title={`Use per bucket, ${period}`}>
          {!v.data && !v.error ? <Loading /> : <BucketsTable buckets={buckets} empty={`No use ${period}.`} />}
        </Panel>

        {a && account && <TransactionsPanel account={account} />}

        <NotYet why="Sandbox quotas per customer are not a limit the Payment Service holds yet (the resource manager has one cap for every bucket); storage used per customer is in neither the blockchain's buckets nor the storage nodes' metrics, only in DAC's era reports.">
          sandboxes at once and storage used, per customer.
        </NotYet>
      </Stack>
    </>
  );
}

const ownerKey = (b: CustomerBucket) => (b.account ? b.account.toLowerCase().replace(/^0x/, '') : `bucket:${b.bucket}`);

const summary = (a: CustomerAccount): AdminAccount => ({
  account: a.account,
  status: a.status,
  email: a.email,
  name: a.name,
  plan: a.plan,
  created_at: '',
});

function planSub(a: CustomerAccount): string {
  const t = a.plan_terms;
  const fee = t ? (t.fee_cents ? `${usd(t.fee_cents / 100)} a ${t.period}` : 'no fee') : '';
  const how = t && t.fee_cents ? (a.plan_paid_by_card ? 'paid by card' : 'set by the cluster manager') : '';
  const next = a.next_plan && a.plan_ends_at ? `moves to ${a.next_plan} on ${time(a.plan_ends_at)}` : '';
  const due = a.plan_status === 'past_due' ? 'fee past due' : '';
  return [fee, how, due, next].filter(Boolean).join(' · ') || a.plan;
}

/**
 * Puts the customer on another plan from now (PUT /v1/admin/accounts/:account/plan):
 * no card subscription, a fee invoiced outside the Payment Service. An account
 * that pays its plan by card changes it itself, in the Developer Console.
 */
function ChangePlan({ c, account, current }: { c: Customer; account: string; current: CustomerAccount }) {
  const pay = usePaymentApi();
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<AdminPlan[] | null>(null);
  const [pick, setPick] = useState(current.plan);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // One Idempotency-Key per request in an open dialog, kept for a retry.
  const idem = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    if (!open || !pay.api) return;
    const ctl = new AbortController();
    idem.current = null;
    setPlans(null);
    setErr(null);
    setPick(current.plan);
    plansApi(pay.api)
      .list(ctl.signal)
      .then((r) => setPlans(r.plans ?? []))
      .catch((e: unknown) => !ctl.signal.aborted && setErr(`Could not read the plans: ${explain(e).message}`));
    return () => ctl.abort();
  }, [open, pay.api, current.plan]);

  if (current.plan_paid_by_card) {
    return (
      <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: 1 }}>
        Paid by card: the customer changes it in the Developer Console.
      </Typography>
    );
  }
  const save = async () => {
    if (!pay.api) return;
    setBusy(true);
    setErr(null);
    try {
      idem.current = idempotencyFor(idem.current, pick);
      c.setLimits(await assignPlan({ api: pay.api }, account, pick, idem.current.key));
      c.reload();
      setOpen(false);
    } catch (e) {
      // The account is not as the page showed it (it paid by card, or the plan changed): read it again.
      if (e instanceof PaymentError && e.status === 409) c.reload();
      setErr(planChangeError(e));
    } finally {
      setBusy(false);
    }
  };
  const live = (plans ?? []).filter((p) => !p.retired_at);
  return (
    <>
      <Button size="small" sx={{ alignSelf: 'flex-start', marginTop: 1, marginLeft: -1 }} onClick={() => setOpen(true)}>
        Change plan
      </Button>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Change the plan</DialogTitle>
        <DialogContent>
          <Typography sx={{ ...text.body, marginBottom: 1.5 }}>
            From now, with no card subscription: a plan’s fee is invoiced outside the Payment Service. The customer’s
            own limits stay. The change is audited by the Payment Service.
          </Typography>
          {err && (
            <Alert severity="error" sx={{ marginBottom: 1.5 }}>
              {err}
            </Alert>
          )}
          {!plans && !err ? (
            <Loading label="Reading the plans…" />
          ) : (
            <RadioGroup value={pick} onChange={(e) => setPick(e.target.value)}>
              {live.map((p) => (
                <FormControlLabel
                  key={p.id}
                  value={p.id}
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <b>{p.name}</b> <Mono>{p.id}</Mono>
                      {p.id === current.plan && (
                        <Box component="span" sx={{ marginLeft: 1 }}>
                          <Pill tone="primary">now</Pill>
                        </Box>
                      )}
                      {!p.public && (
                        <Box component="span" sx={{ marginLeft: 1 }}>
                          <Pill>agreed one to one</Pill>
                        </Box>
                      )}
                      <Typography sx={{ ...text.caption, color: color.textTertiary }}>
                        {[
                          p.fee_cents ? `${usd(p.fee_cents / 100)} a ${p.period}` : 'no fee',
                          p.included_cents ? `${usd(p.included_cents / 100)} of use included` : '',
                          planLine(p.limits),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Typography>
                    </Box>
                  }
                />
              ))}
            </RadioGroup>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="contained" onClick={save} disabled={busy || !plans || pick === current.plan}>
            Put on {live.find((p) => p.id === pick)?.name ?? pick}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

/** The account's limits: its plan's, its own (set here), and what applies. */
function LimitsPanel({ c, account, planName }: { c: Customer; account: string; planName: string }) {
  const pay = usePaymentApi();
  const limits = c.limits!;
  const rows = useMemo(() => limitRows(limits), [limits]);
  const initial = useMemo(() => Object.fromEntries(rows.map((r) => [r.key, draftOf(r)])), [rows]);
  const [draft, setDraft] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  // One Idempotency-Key per request, kept for a retry after a failure.
  const idem = useRef<{ sig: string; key: string } | null>(null);
  useEffect(() => setDraft(initial), [initial]);

  const dirty = rows.some((r) => (draft[r.key] ?? '') !== initial[r.key]);
  const parsed = ownFrom(rows, draft);
  const hasOwn = limits.override !== null;

  const run = async (what: 'save' | 'clear') => {
    if (!pay.api) return;
    if (what === 'save' && 'error' in parsed) return setNote({ tone: 'error', text: parsed.error });
    setBusy(true);
    setNote(null);
    try {
      const own = 'own' in parsed ? parsed.own : null;
      idem.current = idempotencyFor(idem.current, JSON.stringify([account, what === 'clear' ? null : own]));
      const next =
        what === 'clear' || own === null
          ? await clearLimits({ api: pay.api }, account, idem.current.key)
          : await putLimits({ api: pay.api }, account, own, idem.current.key);
      idem.current = null;
      c.setLimits(next);
      setNote({
        tone: 'success',
        text: `${next.override ? 'Saved.' : 'Back on the plan’s limits.'} The gateways get it on their next read of the account list.`,
      });
    } catch (e) {
      setNote({ tone: 'error', text: `Not saved: ${explain(e).message}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      flush
      title="Limits"
      subtitle={`For the whole account, all its buckets. ${planName} plan: ${planLine(limits.plan_limits)}.`}
      actions={
        <Stack direction="row" spacing={1}>
          {hasOwn && (
            <Button size="small" disabled={busy} onClick={() => void run('clear')}>
              Back to the plan’s
            </Button>
          )}
          <Button size="small" variant="outlined" disabled={busy || !dirty} onClick={() => setDraft(initial)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            disabled={busy || !dirty || 'error' in parsed}
            onClick={() => void run('save')}
          >
            Save limits
          </Button>
        </Stack>
      }
    >
      {note && (
        <Alert severity={note.tone} sx={{ margin: '0 20px 12px' }} onClose={() => setNote(null)}>
          {note.text}
        </Alert>
      )}
      <RowsTable
        rows={rows}
        rowKey={(r) => r.key}
        columns={[
          {
            label: 'Limit',
            render: (r) => (
              <Box>
                {r.key.startsWith('model:') && r.key !== 'model:*' ? <Mono>{r.label}</Mono> : <b>{r.label}</b>}
                {r.sub && <Typography sx={{ ...text.caption, color: color.textTertiary }}>{r.sub}</Typography>}
              </Box>
            ),
          },
          { label: 'From the plan', align: 'right', render: (r) => amount(r.plan, r.unit) },
          {
            label: 'This customer',
            align: 'right',
            title: `Empty: the plan’s. "${NO_LIMIT}": none for this customer.`,
            render: (r) => {
              const p = draft[r.key] ?? '';
              const bad = 'error' in parsed && parsed.error.startsWith(`${r.label}:`);
              return (
                <TextField
                  size="small"
                  value={p}
                  placeholder="plan’s"
                  error={bad}
                  disabled={busy}
                  onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                  inputProps={{ 'aria-label': `${r.label}, this customer`, style: { textAlign: 'right' } }}
                  sx={{ width: 110 }}
                />
              );
            },
          },
          {
            label: 'Applies',
            align: 'right',
            render: (r) => (
              <Stack direction="row" spacing={0.75} justifyContent="flex-end" alignItems="center">
                {r.own !== undefined && <Pill tone="primary">own</Pill>}
                <span>{amount(r.applies, r.unit)}</span>
              </Stack>
            ),
          },
        ]}
      />
      <Typography sx={{ ...text.caption, color: color.textTertiary, padding: '10px 20px' }}>
        Empty is the plan’s limit; “{NO_LIMIT}” lifts it for this customer. A cap on one model keeps the plan’s caps on
        the others. Saving replaces every limit of its own at once and is audited by the Payment Service.
        {'error' in parsed && dirty ? ` ${parsed.error}.` : ''}
      </Typography>
    </Panel>
  );
}

const amount = (n: number | null, unit: string) => (n === null ? 'no limit' : `${num(n, 0)} ${unit}`);

const TX_TONE: Record<string, Tone> = {
  topup: 'success',
  charge: 'neutral',
  plan_fee: 'primary',
  plan_credit: 'success',
  credit: 'success',
};

function TransactionsPanel({ account }: { account: string }) {
  const [type, setType] = useState<'topup' | 'charge' | null>(null);
  const tx = useTransactions(account, type);
  const rows = tx.page?.transactions ?? [];
  return (
    <Panel
      flush
      title="Transactions"
      subtitle="A charge is what the chain took from the deposit between two readings; a plan fee is paid by card and leaves the deposit as it is."
      actions={
        <ToggleButtonGroup
          size="small"
          exclusive
          value={type ?? 'all'}
          onChange={(_, val: string | null) => val && setType(val === 'all' ? null : (val as 'topup' | 'charge'))}
          aria-label="Transaction type"
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="topup">Top-ups</ToggleButton>
          <ToggleButton value="charge">Charges</ToggleButton>
        </ToggleButtonGroup>
      }
    >
      {tx.state === 'error' && tx.error && (
        <CouldNotRead error={{ source: 'the Payment Service', detail: tx.error.message }} what="the transactions" />
      )}
      {tx.state === 'loading' && !tx.page ? (
        <Loading />
      ) : tx.state === 'error' && !tx.page ? null : (
        <RowsTable
          rows={rows}
          rowKey={(t) => `${t.type}:${t.at}:${t.payment_id ?? t.period_start ?? ''}`}
          empty={`No ${type === 'topup' ? 'top-ups' : type === 'charge' ? 'charges' : 'transactions'} in the last 12 months.`}
          columns={[
            { label: 'Date', render: (t) => time(t.at) },
            { label: 'Type', render: (t) => <Pill tone={TX_TONE[t.type]}>{TX_LABEL[t.type]}</Pill> },
            {
              label: 'Amount',
              align: 'right',
              render: (t) => {
                const m = txAmount(t);
                return (
                  <Box component="span" sx={{ color: m.sign === '+' ? color.success : undefined, fontWeight: 600 }}>
                    {m.sign}
                    {usd(m.usd)}
                  </Box>
                );
              },
            },
            { label: 'Details', render: (t) => txDetails(t, time) },
          ]}
        />
      )}
      {(tx.prev || tx.next) && (
        <Stack direction="row" justifyContent="flex-end" spacing={1} alignItems="center" sx={{ padding: '10px 20px' }}>
          <Typography sx={{ ...text.caption }}>Page {tx.index + 1}</Typography>
          <Button size="small" variant="outlined" disabled={!tx.prev} onClick={() => tx.prev?.()}>
            Previous
          </Button>
          <Button size="small" variant="outlined" disabled={!tx.next} onClick={() => tx.next?.()}>
            Next
          </Button>
        </Stack>
      )}
    </Panel>
  );
}

/** A customer's buckets and what each used. */
function BucketsTable({ buckets, empty }: { buckets: CustomerBucket[]; empty: string }) {
  return (
    <RowsTable
      rows={buckets}
      rowKey={(b) => `${b.bucket}`}
      empty={empty}
      columns={[
        { label: 'Bucket', render: (b) => <Mono>{b.bucket}</Mono> },
        {
          label: 'Tokens in / out',
          align: 'right',
          render: (b) => (b.inference ? `${compact(b.inference.tokens_in)} / ${compact(b.inference.tokens_out)}` : '—'),
        },
        { label: 'Requests', align: 'right', render: (b) => (b.inference ? compact(b.inference.requests) : '—') },
        { label: 'GPU units', align: 'right', render: (b) => (b.inference ? num(b.inference.gpu_units, 2) : '—') },
        {
          label: 'Peak at once',
          align: 'right',
          title: 'The most inference requests in flight at once, sampled every 30 s',
          render: (b) => (b.inference ? num(b.inference.peak_in_flight ?? 0, 0) : '—'),
        },
        {
          label: 'Refused',
          align: 'right',
          title: 'Requests refused with 429: at the limit / with the model full',
          render: (b) =>
            b.inference ? (
              <Box
                component="span"
                sx={(b.inference.refused_at_limit ?? 0) > 0 ? { color: color.warning, fontWeight: 600 } : {}}
              >
                {num(b.inference.refused_at_limit ?? 0, 0)} / {num(b.inference.refused_model_full ?? 0, 0)}
              </Box>
            ) : (
              '—'
            ),
        },
        { label: 'Sandboxes', align: 'right', render: (b) => (b.sandboxes ? num(b.sandboxes.sandboxes, 0) : '—') },
        {
          label: 'Billed vCPU-h',
          align: 'right',
          render: (b) => (b.sandboxes ? vcpuHours(b.sandboxes.billed_cpu_s) : '—'),
        },
        {
          label: 'Billed GiB-h',
          align: 'right',
          render: (b) => (b.sandboxes ? gibHours(b.sandboxes.billed_ram_gib_s) : '—'),
        },
        { label: 'Last active', render: (b) => (b.last_active ? ago(b.last_active) : '—') },
      ]}
    />
  );
}
