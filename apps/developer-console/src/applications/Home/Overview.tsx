import { Box, Button, Stack, Typography } from '@cluster-apps/ui';
import { useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';

import type { Statement } from '~/billing/api';
import type { Part, PricedSandboxes } from '~/billing/useMonthUsage';
import type { InferenceUsage } from '~/billing/usage';
import { usd } from '~/billing/format';
import { Section } from '~/components';
import { denials } from '~/compute/egressRules';
import { EXIT_KIND_LABEL, exitReasonSentence } from '~/compute/exitReasons';
import { fmtAgo, shortId } from '~/compute/format';
import { useEgressLog, useNow } from '~/compute/hooks';
import { isLive, type EgressEntry, type Sandbox } from '~/compute/types';
import type { UsageData } from '~/inference/usageReads';
import { color, text } from '~/theme/tokens';
import { ACTIONABLE, activityTiles, EGRESS_MAX, type ActivityRange, type Source } from './activity';
import { Activity } from './ActivityTiles';

const DAY_MS = 24 * 60 * 60 * 1000;

const Grid = ({ min, children }: { min: number; children: React.ReactNode }) => (
  <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
    {children}
  </Box>
);

const partUsd = (p: Part<{ usd: number }>): number | null => (p.kind === 'ready' ? p.data.usd : null);

export type AttentionItem = { tone: 'bad' | 'warn'; title: string; detail: string; to: string; action: string };

/**
 * What needs the developer, most urgent first: no balance, a balance that runs
 * out within three days, sandboxes that ended on something they can fix in
 * the last day, and hosts the egress proxy refused in the last day. Pure.
 */
export function attentionItems(input: {
  balance: number | null;
  runwayDays: number | null;
  sandboxes: Sandbox[];
  refused: { host: string; count: number; sandboxId: string | null }[];
  now: number;
}): AttentionItem[] {
  const out: AttentionItem[] = [];
  if (input.balance != null && input.balance <= 0)
    out.push({
      tone: 'bad',
      title: 'Your balance is $0',
      detail: 'New model requests and sandboxes are refused until you add funds.',
      to: '/billing?add=1',
      action: 'Add funds',
    });
  else if (input.runwayDays != null && input.runwayDays >= 0 && input.runwayDays < 3)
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
      action: 'Open',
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
      title: `A sandbox was blocked from reaching ${host}`,
      detail: `${r.count} time${r.count === 1 ? '' : 's'} in the last 24 hours. Nothing is reachable until you allow it.`,
      to: r.sandboxId ? `/sandboxes/list/${r.sandboxId}?tab=egress` : '/sandboxes',
      action: 'Review',
    });
  return out;
}

const Attention = ({ items }: { items: AttentionItem[] }) => (
  <Section title="Needs attention" flush>
    {items.length === 0 ? (
      <Typography sx={{ ...text.secondary, padding: '14px 22px' }}>Nothing needs you right now.</Typography>
    ) : (
      items.map((i) => (
        <Stack
          key={i.title}
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          spacing={2}
          sx={{ padding: '12px 22px', borderTop: `1px solid ${color.border}` }}
        >
          <Box minWidth={0}>
            <Typography sx={{ ...text.value, fontSize: 14, color: i.tone === 'bad' ? color.danger : color.warning }}>
              {i.title}
            </Typography>
            <Typography sx={text.secondary}>{i.detail}</Typography>
          </Box>
          <Button
            component={NavLink}
            to={i.to}
            size="small"
            variant="outlined"
            color="secondary"
            sx={{ flexShrink: 0 }}
          >
            {i.action}
          </Button>
        </Stack>
      ))
    )}
  </Section>
);

const SpendBars = ({ rows }: { rows: { name: string; usd: number | null; to: string }[] }) => {
  const max = Math.max(...rows.map((r) => r.usd ?? 0), 0);
  return (
    <Section title="Spend by service" actions={<Typography sx={text.caption}>This month, estimate</Typography>}>
      <Stack spacing={1.5}>
        {rows.map((r) => (
          <Box
            key={r.name}
            component={NavLink}
            to={r.to}
            sx={{
              display: 'grid',
              gridTemplateColumns: '96px 1fr 80px',
              alignItems: 'center',
              gap: '12px',
              textDecoration: 'none',
              color: 'inherit',
            }}
          >
            <Typography sx={text.body}>{r.name}</Typography>
            <Box sx={{ height: 10, borderRadius: 5, backgroundColor: color.grid, overflow: 'hidden' }}>
              <Box
                sx={{
                  height: '100%',
                  width: `${max > 0 && r.usd ? Math.max(2, (r.usd / max) * 100) : 0}%`,
                  backgroundColor: color.primary,
                }}
              />
            </Box>
            <Typography sx={{ ...text.value, fontSize: 14, textAlign: 'right' }}>
              {r.usd == null ? '…' : usd(r.usd)}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Section>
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
 * Home once the account has used something: what needs attention, the
 * Activity tiles over a chosen range against the one before, the month's
 * spend by service, and the latest sandboxes. Only what spans the services;
 * each service's own page has its details.
 */
export function Overview({
  balance,
  statement,
  inference,
  sandboxMonth,
  sandboxes,
  sandboxRead,
  usage,
  gpuPrice,
  range,
  onRange,
  signIn,
}: {
  balance: number | null;
  statement: Statement | null;
  inference: Part<InferenceUsage>;
  sandboxMonth: Part<PricedSandboxes>;
  sandboxes: Sandbox[] | null;
  /** The sandbox list for the tiles, with whether it was cut short, or why there is none. */
  sandboxRead: Source<{ items: Sandbox[]; truncated: boolean }>;
  /** Inference usage over `range` and the period before it. */
  usage: Source<UsageData>;
  /** Dollars per GPU unit, for the model-spend chart; null while unknown. */
  gpuPrice: number | null;
  range: ActivityRange;
  onRange: (r: ActivityRange) => void;
  /** Set when reading usage needs the wallet to sign (a click). */
  signIn?: () => void;
}) {
  // Two days of refusals: the last 24 hours for Needs attention and the tile, the day before to compare.
  const [since] = useState(() => new Date(Date.now() - 2 * DAY_MS).toISOString());
  const log = useEgressLog({ decision: 'denied', since }, { max: EGRESS_MAX });
  const now = useNow(30_000);
  const refused = useMemo(
    () => denials((log.data?.items ?? []).filter((e) => now - Date.parse(e.ts) < DAY_MS)),
    [log.data, now],
  );
  const runwayDays = statement?.estimate?.runway_days ?? null;
  const items = attentionItems({ balance, runwayDays, sandboxes: sandboxes ?? [], refused, now });

  const inferenceUsd = partUsd(inference);
  const sandboxUsd = partUsd(sandboxMonth);
  const liveTotal = inferenceUsd != null || sandboxUsd != null ? (inferenceUsd ?? 0) + (sandboxUsd ?? 0) : null;
  const estimate = statement?.estimate?.month_total_cents;
  const spent = liveTotal ?? (estimate != null ? estimate / 100 : null);
  const spend: Source<number> =
    spent != null
      ? { kind: 'ready', data: spent }
      : inference.kind === 'loading' || sandboxMonth.kind === 'loading'
        ? { kind: 'loading' }
        : signIn
          ? { kind: 'signin' }
          : { kind: 'nodata', why: 'Couldn’t read this month’s usage.' };
  const egress: Source<{ items: EgressEntry[]; truncated: boolean }> = log.data
    ? { kind: 'ready', data: log.data }
    : sandboxRead.kind !== 'ready' && sandboxRead.kind !== 'loading'
      ? sandboxRead
      : log.error
        ? { kind: 'nodata', why: 'Couldn’t read the egress log.' }
        : { kind: 'loading' };
  const tiles = activityTiles({ range, nowMs: now, usage, spend, gpuPrice, sandboxes: sandboxRead, egress });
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
      <Activity range={range} onRange={onRange} tiles={tiles} signIn={signIn} />
      <Grid min={340}>
        <SpendBars
          rows={[
            { name: 'Inference', usd: inferenceUsd, to: '/inference/usage' },
            { name: 'Sandboxes', usd: sandboxUsd, to: '/sandboxes/usage' },
          ]}
        />
        <RecentSandboxes items={recent} now={now} />
      </Grid>
    </Stack>
  );
}
