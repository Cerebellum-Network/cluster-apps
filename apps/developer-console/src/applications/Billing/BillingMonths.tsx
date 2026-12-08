import { Box, Button, Typography, Stack, IconButton, Collapse } from '@cluster-apps/ui';
import { KeyboardArrowRight } from '@mui/icons-material';
import { useMemo, useState, type ReactNode } from 'react';

import { Section, Pill } from '~/components';
import { color, text } from '~/theme/tokens';
import { useModels } from '~/inference/useInference';
import type { Payment, Prices, Statement } from '~/billing/api';
import type { Loadable } from '~/billing/useBilling';
import { compact as compactNum, money, monthLabel, plainSmall, runway, shortDate, usdExact } from '~/billing/format';
import { topupNote } from '~/billing/model';
import { includedUse, planFees } from '~/billing/plans';
import { usedOf } from '~/billing/usedOf';
import { hours, monthOf, monthSpan, usageText, type InferenceUsage, type UnitPrices } from '~/billing/usage';
import {
  LIVE_MS,
  pricesPart,
  pricingByModel,
  useMeterKey,
  useMonthInference,
  useSandboxMonths,
  type Part,
  type PricedSandboxes,
} from '~/billing/useMonthUsage';

/** Cents → "$4.80"; a missing figure is a dash. */
const cents = (c: number | undefined | null) => (c == null ? '—' : money(c / 100));

/** Exact micro-dollars when the service sends them, else whole cents. */
const exact = (micros: number | undefined | null, c: number | undefined | null) =>
  micros != null ? usdExact(micros / 1e6) : cents(c);

/**
 * Used is an estimate at the network's unit prices, which are fractions of a
 * cent: it keeps three significant figures below a cent ("$0.00151"), so it
 * visibly moves as it is used. Charged and Top-ups stay in whole cents.
 */
const usedMoney = (v: number) => usdExact(v);

/** A part's money: a dash until it is read, and when it can't be. */
const partMoney = (p: Part<{ usd: number }>) => (p.kind === 'ready' ? usedMoney(p.data.usd) : '—');

const tabular = { fontVariantNumeric: 'tabular-nums' } as const;

/**
 * The months, newest first, in one card (mockup board dv_13_bill): the open
 * month in full — Used live, Charged from the balance, Top-ups, and what the
 * use was at list price — then each past month as one line with the same three
 * figures, opening to the same shape. The balance is shown once, above, and
 * never per month.
 *
 * - Used: the gateways' meters × prices (billing/useMonthUsage.ts), an estimate.
 * - Charged, Top-ups: the account's statements (payment-service); Charged moves
 *   once a charge period, with the balance.
 */
export function BillingMonths({
  statements,
  payments,
  prices,
  nameOf,
}: {
  statements: Loadable<Statement[] | null>;
  payments: Payment[] | null;
  prices: Loadable<Prices | null>;
  /** A plan's name by its id, for the month's plan fee. */
  nameOf: (id: string) => string;
}) {
  const current = monthOf(Date.now());
  const byMonth = useMemo(() => new Map((statements.data ?? []).map((s) => [s.month, s])), [statements.data]);
  const past = useMemo(
    () =>
      [...new Set((statements.data ?? []).map((s) => s.month))]
        .filter((m) => m < current)
        .sort()
        .reverse(),
    [current, statements.data],
  );
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (m: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });

  const models = useModels();
  const manifests = useMemo(() => pricingByModel(models.cards), [models.cards]);
  const meter = useMeterKey();
  const unit = useMemo(() => pricesPart(prices), [prices]);
  const sandboxFor = useSandboxMonths(past[past.length - 1] ?? current, unit);

  const shared = { meter, manifests, prices: unit, payments, nameOf };
  // The service doesn't serve statements yet (404): say so once, not $0 per month.
  const noStatements = statements.settled && statements.data === null;

  return (
    <Section flush>
      {meter.signIn && (
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ padding: '16px 22px 0' }}>
          <Typography sx={text.body}>
            Usage is read with a 30-day access token your SSCP wallet signs. It asks for your passkey once.
          </Typography>
          <Button size="small" variant="contained" onClick={meter.signIn}>
            Continue
          </Button>
        </Stack>
      )}
      <MonthBlock
        {...shared}
        month={current}
        live
        open
        statement={byMonth.get(current) ?? null}
        sandboxes={sandboxFor(current)}
      />
      {noStatements && (
        <Typography sx={{ ...text.caption, padding: '0 22px 16px' }}>
          Charged and Top-ups by month aren’t available yet.
        </Typography>
      )}
      {statements.error && (
        <Typography sx={{ ...text.caption, padding: '0 22px 16px' }} color="error">
          Couldn’t read your charges and top-ups. {statements.error}
        </Typography>
      )}
      {past.map((m) => (
        <MonthBlock
          {...shared}
          key={m}
          month={m}
          live={false}
          open={open.has(m)}
          onToggle={() => toggle(m)}
          statement={byMonth.get(m) ?? null}
          sandboxes={sandboxFor(m)}
        />
      ))}
    </Section>
  );
}

interface MonthProps {
  month: string;
  /** The open month: read again every LIVE_MS, always expanded, no toggle. */
  live: boolean;
  open: boolean;
  onToggle?: () => void;
  statement: Statement | null;
  payments: Payment[] | null;
  nameOf: (id: string) => string;
  meter: ReturnType<typeof useMeterKey>;
  manifests: ReturnType<typeof pricingByModel>;
  prices: Part<UnitPrices>;
  sandboxes: Part<PricedSandboxes>;
}

const STATUS: Record<Statement['status'], { label: string; tone: 'warning' | 'neutral' | 'success' }> = {
  open: { label: 'In progress', tone: 'warning' },
  closing: { label: 'Closing', tone: 'neutral' },
  final: { label: 'Closed', tone: 'success' },
};

function MonthBlock(props: MonthProps) {
  const { month, live, open, onToggle, statement, payments, nameOf, meter, manifests, prices, sandboxes } = props;
  const inference = useMonthInference(month, live, meter, manifests, prices);
  const used = usedOf(inference, sandboxes);
  const t = statement?.totals;
  // No statement (loading, or none for this month): a dash, never $0.00.
  const charged = t ? exact(t.charges_usd_micros, t.charges_usd_cents ?? 0) : '—';
  const topups = t ? cents(t.payments_in_cents ?? 0) : '—';
  const label = monthLabel(month);
  // The plan, paid by card: not in Charged (it never comes off the balance).
  const included = useMemo(() => includedUse(payments, month), [payments, month]);
  const fees = useMemo(() => planFees(payments, month, nameOf), [payments, month, nameOf]);
  const status = statement ? STATUS[statement.status] : live ? STATUS.open : null;

  const estimate = live && statement?.estimate;
  const forecast = estimate
    ? [
        `About ${exact(estimate.month_total_micros, estimate.month_total_cents)} by ${shortDate(new Date(monthSpan(month).end - 86_400_000))}`,
        estimate.runway_days >= 0
          ? `balance lasts ${runway(estimate.runway_days, 1).text.replace('about ', '~')}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  const topupLine = [
    topupNote(payments, month),
    t?.credits_in_cents ? `plus ${cents(t.credits_in_cents)} in credits` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Box sx={{ '& + &': { borderTop: `1px solid ${color.border}` } }}>
      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        onClick={onToggle}
        sx={{ padding: live ? '16px 22px 12px' : '10px 22px 10px 12px', cursor: onToggle ? 'pointer' : 'default' }}
      >
        {onToggle && (
          <IconButton
            size="small"
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <KeyboardArrowRight
              sx={{ fontSize: 20, transition: 'transform 150ms', transform: open ? 'rotate(90deg)' : 'none' }}
            />
          </IconButton>
        )}
        <Typography sx={text.value}>{label}</Typography>
        {status && <Pill tone={status.tone}>{status.label}</Pill>}
        <Box flex={1} />
        {live
          ? forecast && <Typography sx={{ ...text.secondary, textAlign: 'right' }}>{forecast}</Typography>
          : !open && (
              <Stack
                direction="row"
                sx={{ ...text.secondary, ...tabular, flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: '20px' }}
              >
                <span>
                  Used <b style={{ color: color.text }}>{partMoney(used)}</b>
                </span>
                <span>
                  Charged <b style={{ color: color.text }}>{charged}</b>
                </span>
                <span>
                  Top-ups <b style={{ color: color.text }}>{topups}</b>
                </span>
              </Stack>
            )}
      </Stack>

      <Collapse in={open} unmountOnExit>
        <Box padding="0 22px 20px">
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' },
              gap: '12px',
            }}
          >
            <Tile
              accent
              label={live ? 'Used this month' : 'Used'}
              value={partMoney(used)}
              note={usedNote(used, live)}
              detail={used.kind === 'error' ? used.detail : undefined}
              error={used.kind === 'error'}
            />
            <Tile label="Charged" value={charged} note={t ? 'Taken from your balance' : undefined} />
            {/* The line explains the figure, so it shows only with one (no statement: a dash, no line). */}
            <Tile label="Top-ups" value={topups} note={(t && topupLine) || undefined} />
          </Box>

          <Box marginTop="18px">
            <Row head item={live ? 'Used this month' : `Used in ${label}`} used="Usage" amount="At list price" />
            {fees.map((f, i) => (
              <Row key={i} group item={f.item} used={f.sub} amount={money(f.amount)} />
            ))}
            <InferenceRows part={inference} />
            <SandboxRows part={sandboxes} />
            {included > 0 && (
              <Row
                group
                item={fees.length ? `Included with ${fees[fees.length - 1].plan}` : 'Included use'}
                used={label}
                amount={`−${money(included)}`}
              />
            )}
          </Box>
        </Box>
      </Collapse>
    </Box>
  );
}

function usedNote(p: Part<{ without: string[]; from: string | null }>, live: boolean): string | undefined {
  if (p.kind === 'loading') return 'Reading…';
  if (p.kind !== 'ready') return p.message;
  const notes = [live ? `Live · updates every ${LIVE_MS / 1000} s · estimate` : 'At network prices · estimate'];
  // The meters no longer keep the month's start: the figure is from this day on.
  if (p.data.from) notes.push(`from ${p.data.from}, older use isn’t kept`);
  if (p.data.without.length) notes.push(`without ${p.data.without.join(' and ')} (not on this network)`);
  return notes.join(' · ');
}

function Tile(props: {
  label: string;
  value: string;
  note?: string;
  detail?: string;
  accent?: boolean;
  error?: boolean;
}) {
  const { label, value, note, detail, accent, error } = props;
  return (
    <Box
      sx={{
        padding: '12px 16px',
        borderRadius: '10px',
        border: `1px solid ${accent ? color.primaryTint : color.border}`,
        backgroundColor: accent ? color.primaryTint : 'transparent',
      }}
    >
      <Typography sx={text.secondary}>{label}</Typography>
      <Typography sx={{ ...text.amount, fontSize: 24, lineHeight: '30px', ...tabular, marginTop: '2px' }}>
        {value}
      </Typography>
      {note && (
        <Typography sx={{ ...text.caption, marginTop: '4px' }} title={detail} color={error ? 'error' : undefined}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

/** One line of the use table: a column head, a group (Inference, Sandboxes) or an item under one. */
function Row(props: { item: string; used: string; amount: string; head?: boolean; group?: boolean }) {
  const { item, used, amount, head, group } = props;
  const sx = head ? text.caption : group ? { ...text.body, fontWeight: 700 } : text.body;
  return (
    <Stack
      direction="row"
      alignItems="baseline"
      spacing={2}
      sx={{
        padding: head ? '6px 0' : '4px 0',
        paddingLeft: !head && !group ? '18px' : 0,
        marginTop: group ? '6px' : 0,
        borderBottom: head ? `1px solid ${color.border}` : 'none',
      }}
    >
      <Typography sx={{ ...sx, flex: 1.4 }}>{item}</Typography>
      <Typography sx={{ ...(head ? sx : text.body), color: head ? undefined : 'text.secondary', flex: 2 }}>
        {used}
      </Typography>
      <Typography sx={{ ...sx, ...tabular, flex: 1, textAlign: 'right' }}>{amount}</Typography>
    </Stack>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <Typography sx={{ ...text.caption, padding: '2px 0 4px 18px' }}>{children}</Typography>;
}

/** GPU units, H100-seconds: "0.000078 GPU units", "1.2K GPU units". */
const gpuText = (n: number) => `${n >= 1 ? compactNum(n) : plainSmall(n)} GPU unit${n === 1 ? '' : 's'}`;

function InferenceRows({ part }: { part: Part<InferenceUsage> }) {
  const n = part.kind === 'ready' ? part.data.models.length : 0;
  const group = (
    <Row group item="Inference" used={n ? `${n} model${n === 1 ? '' : 's'}` : ''} amount={partMoney(part)} />
  );
  if (part.kind === 'loading')
    return (
      <>
        {group}
        <Note>Reading…</Note>
      </>
    );
  if (part.kind !== 'ready')
    return (
      <>
        {group}
        <Note>{part.message}</Note>
      </>
    );
  return (
    <>
      {group}
      {!n && <Note>No inference this month.</Note>}
      {part.data.models.map((m) => (
        <Row
          key={m.model}
          item={m.model}
          used={m.gpuUnits === 0 ? usageText(m) : `${usageText(m)} · ${gpuText(m.gpuUnits)}`}
          amount={m.gpuUnits === 0 ? 'not priced' : usedMoney(m.usd)}
        />
      ))}
    </>
  );
}

function SandboxRows({ part }: { part: Part<PricedSandboxes> }) {
  const group = <Row group item="Sandboxes" used="CPU and RAM, as billed" amount={partMoney(part)} />;
  if (part.kind === 'loading')
    return (
      <>
        {group}
        <Note>Reading…</Note>
      </>
    );
  if (part.kind !== 'ready')
    return (
      <>
        {group}
        <Note>{part.message}</Note>
      </>
    );
  const { cpuSeconds, ramGibSeconds, partial, cpu, ram } = part.data;
  if (cpuSeconds === 0 && ramGibSeconds === 0)
    return (
      <>
        {group}
        <Note>No sandboxes this month.</Note>
      </>
    );
  const floor = partial ? 'at least ' : '';
  return (
    <>
      {group}
      <Row item="CPU" used={`${floor}${hours(cpuSeconds / 3600)} vCPU-h`} amount={usedMoney(cpu)} />
      <Row item="RAM" used={`${floor}${hours(ramGibSeconds / 3600)} GiB-h`} amount={usedMoney(ram)} />
    </>
  );
}
