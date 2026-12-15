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
import { isLive, type ExitKind, type Sandbox } from '~/compute/types';
import { color, text } from '~/theme/tokens';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Endings a developer can act on; a terminate or a clean exit needs nothing. */
const ACTIONABLE: ExitKind[] = ['oom', 'memory_reclaimed', 'timeout', 'disk_limit', 'insufficient_balance', 'failed'];

const Tile = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <Box
    sx={{
      padding: '16px 18px',
      borderRadius: '12px',
      border: `1px solid ${color.border}`,
      backgroundColor: color.surface,
      minWidth: 0,
    }}
  >
    <Typography sx={text.label}>{label}</Typography>
    <Typography sx={{ ...text.amount, marginTop: '4px' }}>{value}</Typography>
    {note && <Typography sx={{ ...text.caption, marginTop: '2px' }}>{note}</Typography>}
  </Box>
);

const Grid = ({ min, children }: { min: number; children: React.ReactNode }) => (
  <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>
    {children}
  </Box>
);

const partUsd = (p: Part<{ usd: number }>): number | null => (p.kind === 'ready' ? p.data.usd : null);
const compactTokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n));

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
 * Home once the account has used something: the month in dollars, the balance
 * and how long it lasts, what needs attention, and the latest sandboxes. Only
 * what spans the services; each service's own page has its details.
 */
export function Overview({
  balance,
  statement,
  inference,
  sandboxMonth,
  sandboxes,
  signIn,
}: {
  balance: number | null;
  statement: Statement | null;
  inference: Part<InferenceUsage>;
  sandboxMonth: Part<PricedSandboxes>;
  sandboxes: Sandbox[] | null;
  /** Set when reading usage needs the wallet to sign (a click). */
  signIn?: () => void;
}) {
  const [since] = useState(() => new Date(Date.now() - DAY_MS).toISOString());
  const log = useEgressLog({ decision: 'denied', since }, { max: 200 });
  const now = useNow(30_000);
  const refused = useMemo(() => denials(log.data?.items ?? []), [log.data]);
  const runwayDays = statement?.estimate?.runway_days ?? null;
  const items = attentionItems({ balance, runwayDays, sandboxes: sandboxes ?? [], refused, now });

  const inferenceUsd = partUsd(inference);
  const sandboxUsd = partUsd(sandboxMonth);
  const liveTotal = inferenceUsd != null || sandboxUsd != null ? (inferenceUsd ?? 0) + (sandboxUsd ?? 0) : null;
  const estimate = statement?.estimate?.month_total_cents;
  const spent = liveTotal ?? (estimate != null ? estimate / 100 : null);
  const tokens = inference.kind === 'ready' ? inference.data.models.reduce((n, m) => n + m.input + m.output, 0) : null;
  const running = sandboxes?.filter((s) => isLive(s.status)).length ?? null;
  const monthStart = Date.parse(`${new Date(now).toISOString().slice(0, 7)}-01T00:00:00Z`);
  const startedThisMonth = sandboxes?.filter((s) => Date.parse(s.created_at) >= monthStart).length ?? null;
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
      <Grid min={200}>
        <Tile label="Spent this month" value={spent == null ? '…' : usd(spent)} note="Estimate, updates live" />
        <Tile
          label="Balance"
          value={balance == null ? '…' : usd(balance)}
          note={
            runwayDays == null || runwayDays < 0
              ? undefined
              : runwayDays > 365
                ? 'More than a year at this pace'
                : `About ${Math.max(1, Math.round(runwayDays))} days at this pace`
          }
        />
        <Tile
          label="Model tokens this month"
          value={tokens == null ? '…' : compactTokens(tokens)}
          note={inferenceUsd == null ? undefined : `${usd(inferenceUsd)} of inference`}
        />
        <Tile
          label="Sandboxes running"
          value={running == null ? '…' : String(running)}
          note={startedThisMonth == null ? undefined : `${startedThisMonth} started this month`}
        />
      </Grid>
      <Attention items={items} />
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
