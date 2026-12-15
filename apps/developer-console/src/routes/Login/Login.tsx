import { Box, Button, LoadingButton, Logo, Stack, Typography } from '@cluster-apps/ui';
import { observer } from 'mobx-react-lite';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { TalkToUsButton } from '~/components/TalkToUsButton';
import { byFee, customBlurb, customOffers, isPaid, type Plan } from '~/billing/plans';
import { usePlans, usePrices } from '~/billing/useBilling';
import {
  filterModels,
  clusterStats,
  docsHref,
  heroNote,
  inferenceFrom,
  MODEL_FILTERS,
  planRows,
  servicePrices,
  type ModelFilter,
} from '~/billing/welcome';
import { useModels } from '~/inference/useInference';
import { taskLabel, type ModelCard, type StatusTone } from '~/inference/model';
import { color, text } from '~/theme/tokens';
import { PlanCard } from '~/components/PlanCard';
import {
  DeliveryIcon,
  DiscordIcon,
  InferenceIcon,
  SandboxesIcon,
  SearchIcon,
  StorageIcon,
} from '~/components/BoardIcons';
import { clusterConfig } from '~/cluster/clusterConfig';
import { useClusterSummary } from '~/cluster/useClusterStats';

import {
  DDC_CLUSTER_NAME,
  DEVELOPER_DOCS_LINK,
  DISCORD_LINK,
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS_LINK,
} from '~/constants';
import { useSession } from '~/wallet/session';
import { returnPath } from '../authGate';
import { forgetPlan, forgetTry, recalledPlan, recalledTry, rememberPlan, rememberTry } from './chosenPlan';

/** Where a signed-in visitor lands after "Get started" or "Try it". */
const INFERENCE_PATH = '/inference';
/** Models listed before "Show all". */
const MODELS_COLLAPSED = 4;

const card = { border: `1px solid ${color.border}`, borderRadius: '16px', backgroundColor: color.surface };
const link = { color: color.primary, fontWeight: 700, textDecoration: 'none' } as const;

const STATUS: Record<string, { text: string; tone: StatusTone }> = {
  available: { text: 'Available', tone: 'success' },
  busy: { text: 'Busy', tone: 'warning' },
  saturated: { text: 'Full right now', tone: 'error' },
  unavailable: { text: 'Unavailable', tone: 'neutral' },
};
const TONE: Record<StatusTone, string> = {
  success: color.success,
  warning: color.warning,
  error: color.danger,
  neutral: color.textTertiary,
};

const Section = ({
  id,
  title,
  actions,
  children,
}: {
  id?: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <Box
    component="section"
    id={id}
    sx={{ padding: { xs: '0 16px 28px', md: '0 64px 32px' }, backgroundColor: color.surface }}
  >
    <Stack
      direction="row"
      alignItems="flex-end"
      justifyContent="space-between"
      flexWrap="wrap"
      gap="12px"
      marginBottom="12px"
    >
      <Typography component="h2" sx={{ fontSize: 24, fontWeight: 700 }}>
        {title}
      </Typography>
      {actions}
    </Stack>
    {children}
  </Box>
);

const Row = ({ label, value, small }: { label: string; value: string; small?: boolean }) => (
  <Stack
    direction="row"
    justifyContent="space-between"
    gap="12px"
    sx={{ padding: small ? '6px 0' : '7px 0', borderTop: `1px solid ${color.border}`, fontSize: small ? 14 : 15 }}
  >
    <Box sx={{ color: color.textSecondary }}>{label}</Box>
    <Box sx={{ fontWeight: small ? 400 : 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{value}</Box>
  </Stack>
);

/** One service on "What you can use": what it is, its price from the chain, and where to read more. */
function ServiceCard({
  icon,
  name,
  blurb,
  headline,
  unitText,
  rows,
  note,
  href,
  cta,
}: {
  icon: ReactNode;
  name: string;
  blurb: string;
  headline?: string | null;
  unitText?: string;
  rows?: { label: string; value: string | null }[];
  note?: string;
  href: string;
  cta: string;
}) {
  return (
    <Stack
      component="a"
      href={href}
      target={href.startsWith('#') ? undefined : '_blank'}
      rel="noopener noreferrer"
      gap="10px"
      sx={{ ...card, flex: 1, minWidth: 0, padding: '20px 22px', textDecoration: 'none', color: color.text }}
    >
      <Stack direction="row" alignItems="center" gap="12px">
        {icon}
        <Typography sx={{ fontSize: 20, fontWeight: 700 }}>{name}</Typography>
      </Stack>
      <Typography sx={{ fontSize: 15, lineHeight: '23px', color: color.textSecondary }}>{blurb}</Typography>
      {headline && (
        <Box>
          <Box component="span" sx={text.amount}>
            {headline}
          </Box>
          <Box component="span" sx={{ fontSize: 15, color: color.textSecondary }}>
            {' '}
            {unitText}
          </Box>
        </Box>
      )}
      {note && <Typography sx={{ ...text.secondary, fontSize: 14 }}>{note}</Typography>}
      {rows && rows.some((r) => r.value) && (
        <Stack>{rows.map((r) => r.value && <Row key={r.label} label={r.label} value={r.value} small />)}</Stack>
      )}
      <Box sx={{ marginTop: 'auto', paddingTop: '2px', fontSize: 15, ...link }}>{cta}</Box>
    </Stack>
  );
}

function ModelRow({ m, busy, onTry }: { m: ModelCard; busy: boolean; onTry: () => void }) {
  const st = STATUS[m.capacity.status] ?? STATUS.unavailable;
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: '1.3fr 1.3fr 1.4fr 1.5fr 1fr 110px' },
        gap: { xs: '6px 12px', md: '16px' },
        alignItems: 'center',
        padding: { xs: '12px 16px', md: '10px 24px' },
        minHeight: 52,
        borderTop: `1px solid ${color.border}`,
      }}
    >
      <Box sx={{ fontSize: 17, fontWeight: 500, overflowWrap: 'anywhere' }}>{m.name}</Box>
      <Box sx={{ fontSize: 15, color: color.textSecondary, gridRow: { xs: 2, md: 'auto' } }}>{taskLabel(m.task)}</Box>
      <Box sx={{ fontSize: 14, display: { xs: 'none', md: 'block' } }}>
        {m.hosting.external ? m.hosting.label : DDC_CLUSTER_NAME}
      </Box>
      <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, gridRow: { xs: 3, md: 'auto' } }}>
        {m.pricePerMillion ? (
          <>
            <Box sx={{ fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>{m.pricePerMillion.amount}</Box>
            <Box sx={{ fontSize: 12, color: color.textTertiary }}>{m.pricePerMillion.note}</Box>
          </>
        ) : (
          '—'
        )}
      </Box>
      <Stack
        direction="row"
        alignItems="center"
        gap="8px"
        sx={{ fontSize: 14, color: TONE[st.tone], gridRow: { xs: 4, md: 'auto' } }}
      >
        <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: TONE[st.tone] }} />
        {st.text}
      </Stack>
      <Box sx={{ justifySelf: 'end', gridColumn: { xs: 2, md: 'auto' }, gridRow: { xs: 1, md: 'auto' } }}>
        <Button size="small" variant="outlined" color="secondary" disabled={busy} onClick={onTry}>
          Try it
        </Button>
      </Box>
    </Box>
  );
}

/**
 * The public page (mockup board dv_01) and the wallet sign-in. The CEF wallet
 * (passkey) is exposed through the React SessionProvider: `connect()` signs in
 * with an existing wallet, `createWallet()` registers a new one. Every number
 * is the cluster's own: plans and trials from payment-service /v1/plans, unit
 * prices from /v1/prices, models from the gateway and their manifests; one
 * that has no source is not shown.
 */
const Login = observer(function Login() {
  const session = useSession();
  const location = useLocation();
  const plans = usePlans();
  const prices = usePrices();
  const models = useModels();
  // Every hook runs before the signed-in early return below: a returning wallet
  // resumes to `connected` after the first render, and a hook skipped then is
  // React error #300.
  const clusterSummary = useClusterSummary();
  // A plan chosen on this page: once signed in, a paid one opens its confirm
  // step on Billing (?plan=<id>), a free one lands on Inference.
  const [chosenId, setChosenId] = useState<string | null>(recalledPlan);
  const chosen = plans.data?.find((p) => p.id === chosenId) ?? null;
  // Get started and Try it sign in, then land on Inference ('' = no model in particular; else that model's id).
  const [tryTarget, setTryTarget] = useState<string | null>(recalledTry);
  const [filter, setFilter] = useState<ModelFilter>('all');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const busy = session.state === 'connecting' || session.state === 'waiting';
  // A sign-in that ends without a wallet (closed, failed) drops the choice, so
  // a later plain sign-in doesn't land on a plan picked before.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) wasBusy.current = true;
    else if (wasBusy.current && session.state !== 'connected') {
      wasBusy.current = false;
      setChosenId(null);
      forgetPlan();
      setTryTarget(null);
      forgetTry();
    }
  }, [busy, session.state]);
  // Signed in: the stored choices are spent (cleared here, not while rendering).
  useEffect(() => {
    if (session.state === 'connected') {
      forgetPlan();
      forgetTry();
    }
  }, [session.state]);

  if (session.state === 'connected') {
    // A plan picked before sign-in (possibly across a reload) needs the catalogue to know if it is paid.
    if (chosenId && plans.loading && !plans.data) return null;
    // Back to the page that sent the user here (router state only, never a URL
    // parameter), query and hash included: a deep link or a Stripe return
    // comes first; else the plan chosen here.
    const back = returnPath(location.state);
    const to =
      back !== '/' || !(chosen || tryTarget !== null)
        ? back
        : chosen && isPaid(chosen)
          ? `/billing?plan=${encodeURIComponent(chosen.id)}`
          : tryTarget
            ? `${INFERENCE_PATH}?quickstart=1&model=${encodeURIComponent(tryTarget)}`
            : tryTarget === ''
              ? INFERENCE_PATH
              : '/';
    return <Navigate to={to} replace />;
  }

  // Choose goes straight to the wallet sign-in (it offers create too); the plan
  // is remembered, and once signed in Billing opens its confirm step.
  const choose = (p: Plan) => {
    start({ plan: p.id });
  };

  /**
   * Every way in sets what happens after sign-in and drops what an earlier,
   * abandoned attempt left: a plain sign-in never lands on a plan or model
   * picked before.
   */
  const start = ({ plan, model }: { plan?: string; model?: string }, how: 'connect' | 'create' = 'connect') => {
    setChosenId(plan ?? null);
    if (plan) rememberPlan(plan);
    else forgetPlan();
    setTryTarget(model ?? null);
    if (model !== undefined) rememberTry(model);
    else forgetTry();
    if (how === 'create') session.createWallet();
    else session.connect();
  };
  const signIn = () => start({});

  const sorted = plans.data ? byFee(plans.data) : [];
  const custom = customOffers(plans.custom);
  const sp = servicePrices(prices.data);
  const stats = clusterStats(clusterSummary);
  const docs = (path: string) => docsHref(clusterConfig.docsUrl, path) ?? DEVELOPER_DOCS_LINK;
  const from = inferenceFrom(models.cards);
  const listed = filterModels(models.cards, filter, query);
  const shown = showAll ? listed : listed.slice(0, MODELS_COLLAPSED);

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: color.page }}>
      <Stack
        component="header"
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{
          padding: { xs: '12px 16px', md: '14px 64px' },
          backgroundColor: color.surface,
          borderBottom: `1px solid ${color.border}`,
        }}
      >
        <Logo>
          <Typography sx={{ fontSize: 16, fontWeight: 500, lineHeight: 1.2 }}>{DDC_CLUSTER_NAME}</Typography>
          <Typography sx={{ fontSize: 12, color: color.textSecondary, lineHeight: 1.2 }}>Developer Console</Typography>
        </Logo>
        <Stack direction="row" alignItems="center" gap={{ xs: '14px', md: '28px' }} sx={{ fontSize: 15 }}>
          <Box
            component="a"
            href={docs('/')}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ color: color.text, textDecoration: 'none' }}
          >
            Docs
          </Box>
          <Box
            component="a"
            href={DISCORD_LINK}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ color: color.text, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <DiscordIcon />
            Discord
          </Box>
          <LoadingButton variant="outlined" size="small" loading={busy} onClick={() => signIn()}>
            Sign in
          </LoadingButton>
        </Stack>
      </Stack>

      <Box
        component="section"
        sx={{
          padding: { xs: '28px 16px', md: '36px 64px 32px' },
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: stats.length ? '1.25fr 1fr' : 'minmax(0, 1fr)' },
          gap: { xs: '28px', md: '56px' },
          alignItems: 'center',
          backgroundColor: color.surface,
        }}
      >
        <Stack gap="14px">
          <Typography
            component="h1"
            sx={{ fontSize: { xs: 40, md: 56 }, lineHeight: 1.07, fontWeight: 700, letterSpacing: '-0.03em' }}
          >
            {DDC_CLUSTER_NAME}
          </Typography>
          <Typography sx={{ fontSize: 20, lineHeight: '30px', color: color.textSecondary, maxWidth: 640 }}>
            Call AI models, store files and serve them to your users, from one account. Pay for what you use.
          </Typography>
          <Stack direction="row" gap="12px" flexWrap="wrap">
            <LoadingButton variant="contained" size="large" loading={busy} onClick={() => start({ model: '' })}>
              Get started
            </LoadingButton>
            <Button variant="outlined" size="large" href="#plans">
              See plans
            </Button>
          </Stack>
          <Typography sx={{ fontSize: 14, color: color.textSecondary }}>
            {heroNote(plans.data, plans.trials)}{' '}
            <Box
              component="button"
              type="button"
              disabled={busy}
              onClick={() => start({}, 'create')}
              sx={{ ...link, background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }}
            >
              New here? Create a wallet
            </Box>
          </Typography>
          {session.error && (
            <Typography color="error" variant="caption">
              {session.error}
            </Typography>
          )}
        </Stack>
        {stats.length > 0 && (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '20px 24px',
              padding: '22px 26px',
              borderRadius: '16px',
              backgroundColor: color.primaryTint,
            }}
          >
            {stats.map((st) => (
              <Stack key={st.label} gap="2px">
                <Box
                  sx={{
                    fontSize: 30,
                    lineHeight: '36px',
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {st.value}
                </Box>
                <Box sx={{ fontSize: 14, color: color.textSecondary }}>{st.label}</Box>
              </Stack>
            ))}
          </Box>
        )}
      </Box>

      {sorted.length > 0 && (
        <Section id="plans" title="Plans">
          <Stack direction={{ xs: 'column', md: 'row' }} gap="20px" alignItems="stretch">
            {sorted.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                rows={planRows(p, plans.trials)}
                action={
                  <Button
                    fullWidth
                    variant={isPaid(p) ? 'contained' : 'outlined'}
                    color={isPaid(p) ? 'primary' : 'secondary'}
                    disabled={busy || p.sold_out}
                    onClick={() => choose(p)}
                  >
                    {p.sold_out ? 'Sold out' : `Choose ${p.name}`}
                  </Button>
                }
              />
            ))}
            {custom.map((c) => (
              <Stack
                key={c.id}
                gap="8px"
                sx={{
                  flex: 0.8,
                  minWidth: 0,
                  borderRadius: '16px',
                  backgroundColor: color.primaryTint,
                  padding: '20px 24px',
                }}
              >
                <Stack
                  direction="row"
                  flexWrap="wrap"
                  alignItems="baseline"
                  justifyContent="space-between"
                  columnGap="12px"
                >
                  <Typography sx={{ fontSize: 20, fontWeight: 700 }}>{c.name}</Typography>
                  <Typography sx={{ fontSize: 15, fontWeight: 500, color: color.textSecondary }}>
                    price agreed with you
                  </Typography>
                </Stack>
                <Typography sx={{ ...text.secondary, fontSize: 14, margin: '-4px 0 4px' }}>
                  More than Pro, with limits set for you.
                </Typography>
                <Typography sx={{ fontSize: 15, lineHeight: '22px', color: color.textSecondary }}>
                  {customBlurb(DDC_CLUSTER_NAME)}
                </Typography>
                <Box sx={{ marginTop: 'auto', paddingTop: '8px' }}>
                  <TalkToUsButton />
                </Box>
              </Stack>
            ))}
          </Stack>
          <Typography sx={{ margin: '10px 0 0', fontSize: 14, color: color.textSecondary }}>
            On every plan you pay for what you use, at the prices below.{' '}
            <Box
              component="a"
              href={docs('/sandboxes/resources-and-billing/')}
              target="_blank"
              rel="noopener noreferrer"
              sx={{ color: 'inherit', textDecoration: 'underline' }}
            >
              Sandboxes are billed per second of vCPU and GiB
            </Box>{' '}
            from your balance, like inference; the plan limit is what runs at once. Idle sandboxes stop after 15
            minutes.
          </Typography>
          <Typography sx={{ margin: '4px 0 0', fontSize: 14, color: color.textSecondary }}>
            Sandboxes: CPU and requests can go above this when the cluster has room; usage is billed the same.
          </Typography>
        </Section>
      )}

      <Section title="What you can use">
        <Stack direction={{ xs: 'column', md: 'row' }} gap="20px" alignItems="stretch">
          <ServiceCard
            icon={<InferenceIcon />}
            name="Inference"
            blurb="Call AI models for chat, speech to text and speakers, with the OpenAI or Anthropic SDK or plain HTTP."
            headline={from ? `from ${from}` : null}
            unitText="per 1M tokens"
            note="Each model has its own price, in the list below."
            href="#models"
            cta="See models and prices"
          />
          <ServiceCard
            icon={<SandboxesIcon />}
            name="Sandboxes"
            blurb="Run your code and agents in isolated containers on the cluster’s nodes, started in under a second."
            headline={sp.sandboxPerVcpuHour}
            unitText="per vCPU-hour"
            rows={[
              { label: 'Memory', value: sp.sandboxPerGibHour && `${sp.sandboxPerGibHour} per GiB-hour` },
              { label: 'Billed', value: sp.sandboxPerVcpuHour && 'per second, while running' },
            ]}
            href={docs('/sandboxes/')}
            cta="Read the sandbox docs"
          />
          <ServiceCard
            icon={<StorageIcon />}
            name="Storage"
            blurb="S3-compatible buckets for your app’s files, kept on independent storage nodes."
            headline={sp.storagePerGbMonth}
            unitText="per GB a month"
            rows={[
              { label: 'Reads', value: sp.readsPerMillion && `${sp.readsPerMillion} per 1M` },
              { label: 'Writes', value: sp.writesPerMillion && `${sp.writesPerMillion} per 1M` },
            ]}
            href={docs('/storage/')}
            cta="Read the storage docs"
          />
          <ServiceCard
            icon={<DeliveryIcon />}
            name="Delivery"
            blurb="Serve public files from your buckets to your users through the cluster’s cache nodes."
            headline={sp.deliveryPerGb}
            unitText="per GB served"
            href={docs('/storage/public-and-private/')}
            cta="Read the delivery docs"
          />
        </Stack>
        <Typography sx={{ margin: '10px 0 0', fontSize: 14, color: color.textSecondary }}>
          One balance in US dollars, counted every hour. Prices are set by the cluster on chain and change only by a
          vote.{' '}
          <Box component="a" href="#plans" sx={link}>
            Plans
          </Box>{' '}
          set how much you can run.
        </Typography>
      </Section>

      <Section
        id="models"
        title="Models"
        actions={
          <Stack direction="row" alignItems="center" gap="8px" flexWrap="wrap">
            {MODEL_FILTERS.map((f) => (
              <Box
                key={f.id}
                component="button"
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                sx={{
                  height: 32,
                  padding: '0 13px',
                  borderRadius: '999px',
                  font: 'inherit',
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: 'pointer',
                  border: `1px solid ${filter === f.id ? color.text : color.border}`,
                  backgroundColor: filter === f.id ? color.text : color.surface,
                  color: filter === f.id ? color.surface : color.text,
                }}
              >
                {f.label}
              </Box>
            ))}
            <Stack
              direction="row"
              alignItems="center"
              gap="8px"
              sx={{
                width: { xs: '100%', sm: 220 },
                height: 34,
                boxSizing: 'border-box',
                padding: '0 12px',
                border: `1px solid ${color.border}`,
                borderRadius: '8px',
                backgroundColor: color.surface,
              }}
            >
              <SearchIcon />
              <Box
                component="input"
                type="search"
                placeholder="Search models"
                aria-label="Search models"
                value={query}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
                sx={{ flex: 1, minWidth: 0, border: 0, outline: 0, background: 'none', font: 'inherit', fontSize: 14 }}
              />
            </Stack>
          </Stack>
        }
      >
        {models.error && (
          <Typography sx={{ ...text.secondary, fontSize: 14 }}>
            The model list isn’t available right now. Try again in a moment.
          </Typography>
        )}
        {!models.error && (
          <Box sx={{ ...card, overflow: 'hidden' }}>
            <Box
              sx={{
                display: { xs: 'none', md: 'grid' },
                gridTemplateColumns: '1.3fr 1.3fr 1.4fr 1.5fr 1fr 110px',
                gap: '16px',
                padding: '10px 24px',
                fontSize: 13,
                color: color.textSecondary,
              }}
            >
              <span>Model</span>
              <span>What it does</span>
              <span>Runs on</span>
              <span>Price</span>
              <span>Now</span>
              <span />
            </Box>
            {models.loading && <Box sx={{ padding: '16px 24px', ...text.secondary }}>Loading models…</Box>}
            {!models.loading && shown.length === 0 && (
              <Box sx={{ padding: '16px 24px', ...text.secondary }}>No models match.</Box>
            )}
            {shown.map((m) => (
              <ModelRow key={m.id} m={m} busy={busy} onTry={() => start({ model: m.id })} />
            ))}
            {listed.length > MODELS_COLLAPSED && (
              <Stack
                alignItems="center"
                sx={{ padding: '12px', borderTop: `1px solid ${color.border}`, backgroundColor: color.page }}
              >
                <Box
                  component="button"
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  sx={{ ...link, background: 'none', border: 0, font: 'inherit', fontSize: 15, cursor: 'pointer' }}
                >
                  {showAll ? 'Show fewer' : `Show all ${listed.length} models ⌄`}
                </Box>
              </Stack>
            )}
          </Box>
        )}
        <Typography sx={{ margin: '12px 0 0', fontSize: 13, color: color.textTertiary }}>
          Status is live. “Try it” signs you in and opens the call for that model.
        </Typography>
      </Section>

      <Stack
        component="footer"
        direction="row"
        gap="24px"
        sx={{
          marginTop: 'auto',
          padding: { xs: '16px', md: '16px 64px' },
          borderTop: `1px solid ${color.border}`,
          backgroundColor: color.surface,
          fontSize: 13,
        }}
      >
        <Box
          component="a"
          href={TERMS_AND_CONDITIONS_LINK}
          target="_blank"
          rel="noopener noreferrer"
          sx={{ color: color.textSecondary, textDecoration: 'none' }}
        >
          Terms
        </Box>
        <Box
          component="a"
          href={PRIVACY_POLICY}
          target="_blank"
          rel="noopener noreferrer"
          sx={{ color: color.textSecondary, textDecoration: 'none' }}
        >
          Privacy
        </Box>
      </Stack>
    </Box>
  );
});

export default Login;
