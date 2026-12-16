import { Box, Button, Stack, Tooltip, Typography } from '@cluster-apps/ui';
import { Link } from '@mui/material';
import { ErrorOutline, WarningAmber } from '@mui/icons-material';
import { useId, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';

import { accountBar } from '~/billing/accountBar';
import type { Statement } from '~/billing/api';
import type { UnitPrices } from '~/billing/usage';
import { usd } from '~/billing/format';
import { Section } from '~/components';
import { denials } from '~/compute/egressRules';
import { EXIT_KIND_LABEL, exitReasonSentence } from '~/compute/exitReasons';
import { fmtAgo, shortId } from '~/compute/format';
import { useEgressLog, useNow } from '~/compute/hooks';
import { isLive, type Sandbox } from '~/compute/types';
import type { UsageData } from '~/inference/usageReads';
import { color, text } from '~/theme/tokens';
import { ACTIONABLE, activityCharts, EGRESS_MAX, type ActivityRange, type Source } from './activity';
import { Activity } from './ActivityCharts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type AttentionItem = { tone: 'bad' | 'warn'; title: string; detail: string; to: string; action: string };

/**
 * What needs the developer, most urgent first: no balance, a balance that runs
 * out within three days (unless the account bar at the top of every page
 * already says it), sandboxes that ended on something they can fix in the
 * last day, and hosts the egress proxy refused in the last day. Pure.
 */
export function attentionItems(input: {
  balance: number | null;
  runwayDays: number | null;
  /** The account bar is showing the balance (or its runway): don't say it twice. */
  moneyInBar?: boolean;
  sandboxes: Sandbox[];
  refused: { host: string; count: number; sandboxId: string | null }[];
  now: number;
}): AttentionItem[] {
  const out: AttentionItem[] = [];
  const money = !input.moneyInBar;
  if (money && input.balance != null && input.balance <= 0)
    out.push({
      tone: 'bad',
      title: 'Your balance is $0',
      detail: 'New model requests and sandboxes are refused until you add funds.',
      to: '/billing?add=1',
      action: 'Add funds',
    });
  else if (money && input.runwayDays != null && input.runwayDays >= 0 && input.runwayDays < 3)
    out.push({
      tone: 'warn',
      title: `Your balance runs out in about ${Math.max(1, Math.round(input.runwayDays))} day${Math.round(input.runwayDays) > 1 ? 's' : ''}`,
      detail: `${usd(input.balance ?? 0)} left at this month’s pace.`,
      to: '/billing?add=1',
      action: 'Add funds',
    });
  const ended = input.sandboxes
    .filter(
      (s) =>
        s.exit_kind &&
        ACTIONABLE.includes(s.exit_kind) &&
        s.ended_at &&
        input.now - Date.parse(s.ended_at) < DAY_MS &&
        // Out of balance is said once, above.
        !(s.exit_kind === 'insufficient_balance' && input.balance != null && input.balance <= 0),
    )
    .sort((a, b) => Date.parse(b.ended_at!) - Date.parse(a.ended_at!))
    .slice(0, 3);
  for (const s of ended)
    out.push({
      tone: 'bad',
      title: `Sandbox ${shortId(s.id)} stopped: ${EXIT_KIND_LABEL[s.exit_kind!].toLowerCase()}`,
      detail: exitReasonSentence(s.exit_reason ?? '', s),
      to: `/sandboxes/list/${s.id}`,
      action: 'Open sandbox',
    });
  const byHost = new Map<string, { count: number; sandboxId: string | null }>();
  for (const r of input.refused) {
    const h = byHost.get(r.host);
    if (h) h.count += r.count;
    else byHost.set(r.host, { count: r.count, sandboxId: r.sandboxId });
  }
  for (const [host, r] of [...byHost.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 2))
    out.push({
      tone: 'warn',
      title: `A sandbox was blocked from reaching ${host}, ${r.count} time${r.count === 1 ? '' : 's'} in the last 24 hours`,
      detail: `${r.count} time${r.count === 1 ? '' : 's'} in the last 24 hours. Nothing is reachable until you allow it.`,
      to: r.sandboxId ? `/sandboxes/list/${r.sandboxId}?tab=egress` : '/sandboxes',
      action: 'Review egress',
    });
  return out;
}

/**
 * Whether the account bar at the top of every page is saying the balance is
 * $0 or about to run out: it shows one thing, most urgent first, so a
 * deposit that hasn't landed or a card trial can take its place.
 */
export function barShowsMoney(input: Parameters<typeof accountBar>[0]): boolean {
  const bar = accountBar(input);
  const money = accountBar({ balance: input.balance, runwayDays: input.runwayDays, cardStrip: null, payments: [] });
  return !!bar && !!money && bar.message === money.message;
}

/** Rows shown before "Show N more". */
export const ATTENTION_SHOWN = 3;

/** The row tints: the account bar's red, and the warning tint. */
const ROW = {
  bad: { bg: '#FDECEC', fg: color.danger, Icon: ErrorOutline, word: 'Error' },
  warn: { bg: color.warningTint, fg: color.warning, Icon: WarningAmber, word: 'Warning' },
} as const;

/** Read by screen readers, not shown. */
const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const;

/**
 * One item. What to do about it (`detail`) shows on hover and when the action
 * has keyboard focus, and is the action's description to a screen reader.
 */
const AttentionRow = ({ item }: { item: AttentionItem }) => {
  const { bg, fg, Icon, word } = ROW[item.tone];
  const detailId = useId();
  return (
    // A fragment, not a string: MUI would also put a string in the row's `title`.
    <Tooltip title={<>{item.detail}</>} describeChild>
      <Stack
        direction="row"
        alignItems="center"
        gap="10px"
        sx={{ position: 'relative', backgroundColor: bg, borderRadius: '10px', padding: '8px 14px' }}
      >
        <Icon titleAccess={word} sx={{ fontSize: 18, color: fg, flexShrink: 0 }} />
        <Typography sx={{ ...text.body, color: color.text, flex: 1, minWidth: 0 }}>{item.title}</Typography>
        <Box component="span" id={detailId} sx={visuallyHidden}>
          {item.detail}
        </Box>
        <Link
          component={NavLink}
          to={item.to}
          aria-describedby={detailId}
          underline="hover"
          sx={{ fontSize: 13, fontWeight: 600, color: fg, flexShrink: 0, whiteSpace: 'nowrap' }}
        >
          {item.action}
        </Link>
      </Stack>
    </Tooltip>
  );
};

/**
 * Needs attention, above the charts: one tinted row per item (icon, one
 * sentence, an action on the right), three at most until "Show N more".
 * Nothing at all when nothing needs the developer.
 */
export const Attention = ({ items }: { items: AttentionItem[] }) => {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const shown = open ? items : items.slice(0, ATTENTION_SHOWN);
  return (
    <Stack component="section" aria-label="Needs attention" spacing="6px">
      {shown.map((i) => (
        <AttentionRow key={i.title} item={i} />
      ))}
      {items.length > ATTENTION_SHOWN && (
        <Box>
          <Link
            component="button"
            type="button"
            underline="hover"
            onClick={() => setOpen((o) => !o)}
            sx={{ fontSize: 13, fontWeight: 600, paddingLeft: '14px' }}
          >
            {open ? 'Show less' : `Show ${items.length - ATTENTION_SHOWN} more`}
          </Link>
        </Box>
      )}
    </Stack>
  );
};

const RecentSandboxes = ({ items, now }: { items: Sandbox[]; now: number }) => (
  <Section
    title="Recent sandboxes"
    flush
    actions={
      <Button component={NavLink} to="/sandboxes/list" size="small" variant="text" color="secondary">
        All
      </Button>
    }
  >
    {items.length === 0 ? (
      <Typography sx={{ ...text.secondary, padding: '14px 22px' }}>No sandboxes yet.</Typography>
    ) : (
      items.map((s) => (
        <Box
          key={s.id}
          component={NavLink}
          to={`/sandboxes/list/${s.id}`}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto auto',
            gap: '12px',
            alignItems: 'center',
            padding: '10px 22px',
            borderTop: `1px solid ${color.border}`,
            textDecoration: 'none',
            color: 'inherit',
            '&:hover': { backgroundColor: color.inset },
          }}
        >
          <Box minWidth={0}>
            <Typography sx={{ ...text.body, fontWeight: 600 }}>{shortId(s.id)}</Typography>
            <Typography sx={{ ...text.caption, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {s.image.ref}
            </Typography>
          </Box>
          <Typography
            sx={{
              ...text.secondary,
              color: isLive(s.status)
                ? color.success
                : s.exit_kind && ACTIONABLE.includes(s.exit_kind)
                  ? color.danger
                  : color.textSecondary,
            }}
          >
            {isLive(s.status) ? 'Running' : s.exit_kind ? EXIT_KIND_LABEL[s.exit_kind] : s.status}
          </Typography>
          <Typography sx={text.caption}>{fmtAgo(s.created_at, now)}</Typography>
        </Box>
      ))
    )}
  </Section>
);

/**
 * Home once the account has used something: what needs attention (only when
 * something does), Activity (spend, model requests and sandboxes as lines
 * over one chosen range), then the latest sandboxes. Only what spans the services; each
 * service's own page has its details.
 */
export function Overview({
  balance,
  statement,
  moneyInBar,
  sandboxes,
  sandboxRead,
  usage,
  prices,
  range,
  onRange,
  signIn,
}: {
  balance: number | null;
  statement: Statement | null;
  /** The account bar at the top of the page is showing the balance or its runway. */
  moneyInBar?: boolean;
  sandboxes: Sandbox[] | null;
  /** The sandbox list for the charts, with whether it was cut short, or why there is none. */
  sandboxRead: Source<{ items: Sandbox[]; truncated: boolean }>;
  /** Inference usage over `range` and the period before it. */
  usage: Source<UsageData>;
  /** The network's unit prices, for the spend chart. */
  prices: Source<UnitPrices>;
  range: ActivityRange;
  onRange: (r: ActivityRange) => void;
  /** Set when reading usage needs the wallet to sign (a click). */
  signIn?: () => void;
}) {
  // The refusals of the last 24 hours, for Needs attention.
  const [since] = useState(() => new Date(Date.now() - DAY_MS).toISOString());
  const log = useEgressLog({ decision: 'denied', since }, { max: EGRESS_MAX });
  const now = useNow(30_000);
  const refused = useMemo(
    () => denials((log.data?.items ?? []).filter((e) => now - Date.parse(e.ts) < DAY_MS)),
    [log.data, now],
  );
  const runwayDays = statement?.estimate?.runway_days ?? null;
  const items = attentionItems({ balance, runwayDays, moneyInBar, sandboxes: sandboxes ?? [], refused, now });
  const charts = useMemo(
    () => activityCharts({ range, nowMs: now, usage, prices, sandboxes: sandboxRead }),
    [range, now, usage, prices, sandboxRead],
  );
  const recent = useMemo(
    () => [...(sandboxes ?? [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 5),
    [sandboxes],
  );

  return (
    <Stack spacing="16px">
      {signIn && (
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography sx={text.body}>
            Your usage is read with a 30-day token your SSCP wallet signs. It asks for your passkey once.
          </Typography>
          <Button size="small" variant="contained" onClick={signIn}>
            Continue
          </Button>
        </Stack>
      )}
      <Attention items={items} />
      <Activity range={range} onRange={onRange} charts={charts} signIn={signIn} />
      <RecentSandboxes items={recent} now={now} />
    </Stack>
  );
}
