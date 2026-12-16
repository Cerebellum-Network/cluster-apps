import { Box, Button, Stack, Typography, styled } from '@cluster-apps/ui';
import { Link } from '@mui/material';

import { useCopy } from '~/hooks/useCopy';
import { cardCreditStrip, planLine, startNotice } from '~/billing/plans';
import { usd } from '~/billing/format';
import { useBalance, usePlans, useProfile } from '~/billing/useBilling';
import { AgentSetupCard, CreditNotice, FundsNotice, PageHeader, Section } from '~/components';
import { DEVELOPER_DOCS_LINK } from '~/constants';
import { docsConfig } from '~/docs/docsConfig';
import { AGENT_PROMPTS, homeGuides, type AgentPrompt } from './content';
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

/**
 * Home: where everyone lands after signing in. Set up a coding agent (the one
 * line, copied from here), what to ask it for, and the guides to read first.
 */
const HomePage = () => {
  const balance = useBalance();
  const profile = useProfile();
  const plans = usePlans();
  const line = planLine(profile.data?.plan, plans.data);
  const docs = docsConfig.url;
  const hasBalance = (balance.data ?? 0) > 0;
  // No card yet and the cluster gives a card trial: ask for the card, whatever the balance.
  const creditStrip = profile.settled && !profile.error ? cardCreditStrip(plans.trials, !!profile.data?.card) : null;

  return (
    <Box>
      <Box marginBottom="20px">
        <PageHeader
          title="Home"
          subtitle="Run agents in sandboxes, call models and keep files in your bucket, all paid from one balance."
          actions={
            <Typography sx={text.secondary}>
              {balance.loading ? 'Balance …' : `Balance ${usd(balance.data ?? 0)}`}
            </Typography>
          }
        />
      </Box>

      {creditStrip ? (
        <CreditNotice message={creditStrip} />
      ) : (
        !balance.loading && !hasBalance && <FundsNotice message={startNotice(plans.trials, !!profile.data?.card)} />
      )}

      {docs && (
        <Stack spacing={2} marginBottom="16px">
          <AgentSetupCard docs={docs} />
          <AgentPrompts />
        </Stack>
      )}

      <Box marginBottom="16px">
        <Guides docs={docs} />
      </Box>

      {line && (
        <Typography sx={text.secondary} paddingX="22px">
          {[line.now, line.next].filter(Boolean).join(' ')}
        </Typography>
      )}
    </Box>
  );
};

export default HomePage;
