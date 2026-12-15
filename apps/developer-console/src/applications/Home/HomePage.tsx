import { Box, Button, Stack, Typography, styled } from '@cluster-apps/ui';
import { Dialog, DialogContent, DialogTitle, IconButton, Link } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';

import { useCopy } from '~/hooks/useCopy';
import { cardCreditStrip, planLine, startNotice } from '~/billing/plans';
import { useBalance, usePlans, usePrices, useProfile, useStatements } from '~/billing/useBilling';
import { pricesPart, pricingByModel, useMeterKey, useMonthInference, useSandboxMonths } from '~/billing/useMonthUsage';
import { monthOf } from '~/billing/usage';
import { useCompute } from '~/compute/ComputeProvider';
import { useSandboxes } from '~/compute/hooks';
import { useAccount } from '~/hooks';
import { useModels } from '~/inference/useInference';
import { AgentSetupCard, CreditNotice, FundsNotice, PageHeader, Section } from '~/components';
import { DEVELOPER_DOCS_LINK } from '~/constants';
import { docsConfig } from '~/docs/docsConfig';
import { AGENT_PROMPTS, homeGuides, type AgentPrompt } from './content';
import { GUIDE_CARDS, homeMode, readSeen, writeSeen, type GuideCard } from './guides';
import { Overview } from './Overview';
import { color, text } from '~/theme/tokens';

const Grid = styled(Box)({
  display: 'grid',
  gap: 12,
});

const Tile = styled(Box)({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: '14px 16px',
  borderRadius: 12,
  border: `1px solid ${color.border}`,
  backgroundColor: color.surface,
});

const GuideLink = styled('a')({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: '14px 16px',
  borderRadius: 12,
  border: `1px solid ${color.border}`,
  textDecoration: 'none',
  color: color.text,
  '&:hover': { backgroundColor: color.grid },
});

const PromptTile = ({ title, prompt }: AgentPrompt) => {
  const [copied, copy] = useCopy();
  return (
    <Tile>
      <Typography variant="caption" color="text.secondary" fontWeight={600}>
        {title}
      </Typography>
      <Typography variant="body2" flex={1}>
        &ldquo;{prompt}&rdquo;
      </Typography>
      <Box>
        <Button size="small" variant="outlined" color="secondary" onClick={() => copy(prompt)}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Box>
    </Tile>
  );
};

/** What to ask once the coding agent is set up: the requests the Cere plugin was checked with. */
export const AgentPrompts = () => (
  <Section title="Then ask it for an agent">
    <Stack spacing={1.5}>
      <Typography sx={text.secondary}>
        Your agent builds it, runs it on Cere and shows you the proof: the sandbox, every request it made, and what the
        run cost.
      </Typography>
      <Grid sx={{ gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        {AGENT_PROMPTS.map((p) => (
          <PromptTile key={p.title} {...p} />
        ))}
      </Grid>
    </Stack>
  </Section>
);

/** The guides most people need first, on the network's docs site. */
export const Guides = ({ docs = docsConfig.url }: { docs?: string }) => {
  const guides = homeGuides(docs);
  return (
    <Section
      title="Guides"
      actions={
        <Link href={docs || DEVELOPER_DOCS_LINK} target="_blank" rel="noopener" variant="body2">
          All docs
        </Link>
      }
    >
      {guides.length === 0 ? (
        <Typography sx={text.secondary}>
          Start with the{' '}
          <Link href={DEVELOPER_DOCS_LINK} target="_blank" rel="noopener">
            developer docs
          </Link>
          .
        </Typography>
      ) : (
        <Grid sx={{ gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(3, 1fr)' } }}>
          {guides.map((g) => (
            <GuideLink key={g.path} href={g.href} target="_blank" rel="noopener">
              <Typography fontWeight={600}>{g.title}</Typography>
              <Typography variant="body2" color="text.secondary">
                {g.description}
              </Typography>
            </GuideLink>
          ))}
        </Grid>
      )}
    </Section>
  );
};

const GuideTile = ({ card, onOpen }: { card: GuideCard; onOpen?: () => void }) => (
  <Box
    component={NavLink}
    to={card.path}
    onClick={onOpen}
    sx={{
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      padding: '18px 20px',
      borderRadius: '12px',
      border: `1px solid ${color.border}`,
      backgroundColor: color.surface,
      textDecoration: 'none',
      color: color.text,
      '&:hover': { borderColor: color.primary },
    }}
  >
    <Typography sx={text.title}>{card.title}</Typography>
    <Typography sx={{ ...text.body, color: color.textSecondary, flex: 1 }}>{card.description}</Typography>
    <Stack direction="row" justifyContent="space-between" alignItems="center" marginTop="8px">
      <Typography sx={text.caption}>{card.time}</Typography>
      <Typography sx={{ ...text.body, color: color.primary, fontWeight: 600 }}>Start ›</Typography>
    </Stack>
  </Box>
);

/** The two guides, side by side: call a model, or run an agent. */
export const GetStarted = ({ onOpen }: { onOpen?: () => void }) => (
  <Grid sx={{ gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
    {GUIDE_CARDS.map((c) => (
      <GuideTile key={c.id} card={c} onOpen={onOpen} />
    ))}
  </Grid>
);

/** Get started, once Home shows the overview: the guides and the coding-agent setup, on demand. */
const GetStartedDialog = ({ open, onClose, docs }: { open: boolean; onClose: () => void; docs?: string }) => (
  <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
      <Typography component="span" sx={text.title}>
        Get started
      </Typography>
      <IconButton aria-label="Close" onClick={onClose} size="small">
        <CloseIcon fontSize="small" />
      </IconButton>
    </DialogTitle>
    <DialogContent dividers sx={{ backgroundColor: 'background.default' }}>
      <Stack spacing={2}>
        <GetStarted onOpen={onClose} />
        {docs && <AgentSetupCard docs={docs} />}
        <Guides docs={docs} />
      </Stack>
    </DialogContent>
  </Dialog>
);

/**
 * Home: where everyone lands after signing in. Before anything is used, the two
 * guides (call a model, run an agent) and the coding-agent setup; after, the
 * account's overview (spend, balance, activity, what needs attention), with the
 * guides behind Get started.
 */
const HomePage = () => {
  const balance = useBalance();
  const profile = useProfile();
  const plans = usePlans();
  const statements = useStatements();
  const owner = useAccount().account ?? null;
  const compute = useCompute();
  const sandboxes = useSandboxes();
  const models = useModels();
  const manifests = useMemo(() => pricingByModel(models.cards), [models.cards]);
  const prices = usePrices();
  const unit = useMemo(() => pricesPart(prices), [prices]);
  const meter = useMeterKey();
  const month = monthOf(Date.now());
  const inference = useMonthInference(month, true, meter, manifests, unit);
  const sandboxMonth = useSandboxMonths(month, unit)(month);
  const statement = useMemo(
    () => (statements.data ?? []).find((s) => s.month === month) ?? null,
    [statements.data, month],
  );

  const [seen, setSeen] = useState(() => readSeen(owner));
  useEffect(() => setSeen(readSeen(owner)), [owner]);
  const mode = homeMode({
    seen,
    sandboxes: sandboxes.data ? sandboxes.data.items.length : null,
    inferenceUnits: inference.kind === 'ready' ? inference.data.gpuUnits : null,
    chargedCents: statement?.totals.charges_usd_cents ?? null,
  });
  useEffect(() => {
    if (mode === 'overview' && !seen) {
      writeSeen(owner);
      setSeen(true);
    }
  }, [mode, seen, owner]);
  const [dialog, setDialog] = useState(false);

  const line = planLine(profile.data?.plan, plans.data);
  const docs = docsConfig.url;
  const hasBalance = (balance.data ?? 0) > 0;
  // No card yet and the cluster gives a card trial: ask for the card, whatever the balance.
  const creditStrip = profile.settled && !profile.error ? cardCreditStrip(plans.trials, !!profile.data?.card) : null;
  const signIn = meter.signIn ?? (compute.status === 'needs-signing' ? compute.retry : undefined);

  return (
    <Box>
      <Box marginBottom="20px">
        <PageHeader
          title="Home"
          subtitle={
            mode === 'start'
              ? 'Call models and run agents in sandboxes, all paid from one balance. Pick where to start.'
              : 'Your account this month, across models, sandboxes and storage.'
          }
          actions={
            mode === 'overview' ? (
              <Button variant="outlined" color="secondary" onClick={() => setDialog(true)}>
                Get started
              </Button>
            ) : undefined
          }
        />
      </Box>

      {creditStrip ? (
        <CreditNotice message={creditStrip} />
      ) : (
        !balance.loading && !hasBalance && <FundsNotice message={startNotice(plans.trials, !!profile.data?.card)} />
      )}

      {mode === 'start' ? (
        <Stack spacing={2}>
          <GetStarted />
          {docs && <AgentSetupCard docs={docs} />}
          {docs && <AgentPrompts />}
          <Guides docs={docs} />
          {signIn && (
            <Typography sx={text.secondary}>
              Used Cere before?{' '}
              <Link component="button" onClick={signIn} sx={{ verticalAlign: 'baseline' }}>
                Show your account overview
              </Link>
            </Typography>
          )}
        </Stack>
      ) : (
        <Overview
          balance={balance.data ?? null}
          statement={statement}
          inference={inference}
          sandboxMonth={sandboxMonth}
          sandboxes={sandboxes.data?.items ?? null}
          signIn={signIn}
        />
      )}

      {line && (
        <Typography sx={{ ...text.secondary, marginTop: '16px' }} paddingX="22px">
          {[line.now, line.next].filter(Boolean).join(' ')}
        </Typography>
      )}

      <GetStartedDialog open={dialog} onClose={() => setDialog(false)} docs={docs} />
    </Box>
  );
};

export default HomePage;
