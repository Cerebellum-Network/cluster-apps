import { Box, Button, Stack, Typography } from '@cluster-apps/ui';
import { Dialog, DialogContent, DialogTitle, IconButton, Link } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { observer } from 'mobx-react-lite';
import { ReactNode, useMemo, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';

import { usePrices } from '~/billing/useBilling';
import { pricesPart, pricingByModel, useMeterKey, useMonthInference } from '~/billing/useMonthUsage';
import { monthOf } from '~/billing/usage';
import { CliLoginNote, Section } from '~/components';
import { useCompute } from '~/compute/ComputeProvider';
import { shortId } from '~/compute/format';
import { useBucketWatch, useSandboxes } from '~/compute/hooks';
import { isLive } from '~/compute/types';
import { docsConfig } from '~/docs/docsConfig';
import { inferenceConfig } from '~/inference/inferenceConfig';
import { chatModelChoices } from '~/inference/model';
import { useModels } from '~/inference/useInference';
import { CodeBlock, QuickstartSteps, StepTitle } from '~/applications/Inference/pages/Quickstart';
import { color, text } from '~/theme/tokens';
import {
  AGENT_MODEL,
  AGENT_OUTPUT,
  CLI_INSTALL,
  cliSecret,
  GUIDE_CARDS,
  agentCommands,
  newestExampleRun,
  type GuideId,
} from './guides';
import { GuideIcon } from './GuideIcon';
import '~/inference/inference.css';

const Banner = ({ tone, children }: { tone: 'wait' | 'ok'; children: ReactNode }) => (
  <Box
    sx={{
      padding: '12px 16px',
      borderRadius: '10px',
      border: `1px solid ${tone === 'ok' ? color.success : color.border}`,
      backgroundColor: tone === 'ok' ? color.successTint : color.inset,
    }}
  >
    {children}
  </Box>
);

/** The next guide, at the foot of this one. */
const Next = ({ label, onClick, action }: { label: string; onClick: () => void; action: string }) => (
  <Stack
    direction="row"
    alignItems="center"
    justifyContent="space-between"
    spacing={2}
    marginTop="20px"
    padding="14px 20px"
    borderRadius="12px"
    sx={{ border: `1px dashed ${color.border}` }}
  >
    <Typography sx={text.body}>{label}</Typography>
    <Button onClick={onClick} variant="outlined" color="secondary">
      {action}
    </Button>
  </Stack>
);

/** The wallet must sign the usage token, and would ask for the passkey: only from a click. */
const ContinueToRead = ({ onClick, what }: { onClick: () => void; what: string }) => (
  <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
    <Typography sx={text.body}>To see {what} here, your SSCP wallet signs a 30-day read token once.</Typography>
    <Button size="small" variant="contained" onClick={onClick}>
      Continue
    </Button>
  </Stack>
);

const tokensOf = (models: { input: number; output: number }[]) => models.reduce((n, m) => n + m.input + m.output, 0);

/**
 * Step 4 of the Inference guide: the month's metered use, read every 30 s; the
 * first read is the baseline, and use above it is the request just made.
 */
const FirstRequest = () => {
  const models = useModels();
  const manifests = useMemo(() => pricingByModel(models.cards), [models.cards]);
  const prices = usePrices();
  const unit = useMemo(() => pricesPart(prices), [prices]);
  const meter = useMeterKey();
  const month = monthOf(Date.now());
  const usage = useMonthInference(month, true, meter, manifests, unit);
  const baseline = useRef<number | null>(null);
  const now = usage.kind === 'ready' ? tokensOf(usage.data.models) : null;
  if (now != null && baseline.current == null) baseline.current = now;
  const arrived = now != null && baseline.current != null && now > baseline.current;

  if (meter.signIn) return <ContinueToRead onClick={meter.signIn} what="your first request arrive" />;
  if (arrived && usage.kind === 'ready')
    return (
      <Banner tone="ok">
        <Typography sx={{ ...text.value, color: color.success }}>✓ Your request arrived</Typography>
        <Typography sx={text.body}>
          {`${(now! - baseline.current!).toLocaleString('en-US')} tokens since you opened this guide. This month: `}
          {`$${usage.data.usd.toFixed(4)} of inference.`}{' '}
          <Link component={NavLink} to="/inference/usage" underline="hover">
            See usage
          </Link>
        </Typography>
      </Banner>
    );
  return (
    <Banner tone="wait">
      <Typography sx={text.value}>Waiting for your request</Typography>
      <Typography sx={text.secondary}>
        {usage.kind === 'error' || usage.kind === 'unavailable'
          ? `${usage.message} Your calls still work; Inference › Usage shows them.`
          : 'Run the example from step 3. This updates by itself every 30 seconds; the meters can take a minute.'}
      </Typography>
    </Banner>
  );
};

const InferenceGuideBody = ({ onSwitch }: { onSwitch: (id: GuideId) => void }) => (
  <Box className="inference-root">
    <QuickstartSteps />
    <Box marginTop="20px">
      <Section>
        <StepTitle no={4} title="See it arrive" />
        <FirstRequest />
      </Section>
    </Box>
    <Next
      label="Next: run an agent that calls these models."
      onClick={() => onSwitch('agent')}
      action="Deploy an agent"
    />
  </Box>
);

/** Step 4 of the agent guide: the example's sandbox, once one starts after the guide opened. */
const AgentRun = ({ since }: { since: number }) => {
  const compute = useCompute();
  useBucketWatch(); // a new account gets its bucket from step 1's cere login, in another tab
  const list = useSandboxes();
  const run = useMemo(() => newestExampleRun(list.data?.items ?? [], since), [list.data, since]);
  if (compute.status === 'needs-signing')
    return <ContinueToRead onClick={compute.retry} what="the agent's sandbox start" />;
  if (!run)
    return (
      <Banner tone="wait">
        <Typography sx={text.value}>Waiting for the agent’s sandbox</Typography>
        <Typography sx={text.secondary}>
          Run step 3. The sandbox shows here as soon as it starts, and in Sandboxes.
        </Typography>
      </Banner>
    );
  const live = isLive(run.status);
  return (
    <Stack spacing={1.5}>
      <Banner tone="ok">
        <Typography sx={{ ...text.value, color: color.success }}>
          {live ? '✓ The agent’s sandbox is running' : '✓ The agent ran'}
        </Typography>
        <Typography sx={text.body}>
          {`The agent's events show in the Logs tab of sandbox ${shortId(run.id)}, for 10 minutes after it ends. It may call the model and PyPI, nothing else, and writes its answer to ${AGENT_OUTPUT}.`}
        </Typography>
        <Box marginTop="8px">
          <Button component={NavLink} to={`/sandboxes/list/${run.id}?tab=logs`} variant="contained" size="small">
            Open its logs
          </Button>
        </Box>
      </Banner>
      <Typography sx={text.secondary}>Or read the answer from your terminal, for 24 hours:</Typography>
      <CodeBlock text={`cere sandbox get-file $ID ${AGENT_OUTPUT}`} />
    </Stack>
  );
};

const Tab = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <Button
    size="small"
    variant={on ? 'contained' : 'text'}
    color={on ? 'primary' : 'secondary'}
    onClick={onClick}
    aria-pressed={on}
  >
    {children}
  </Button>
);

const AgentGuideBody = observer(({ onSwitch }: { onSwitch: (id: GuideId) => void }) => {
  const [since] = useState(() => Date.now() - 60_000);
  const [tab, setTab] = useState<'cli' | 'python'>('cli');
  const { cards } = useModels();
  const model = chatModelChoices(cards)[0] ?? AGENT_MODEL;
  const commands = agentCommands(inferenceConfig.apiUrl, model);
  const docs = docsConfig.url;
  return (
    <Box>
      <Stack spacing="20px">
        <Section>
          <StepTitle no={1} title="Install the CLI and sign in" />
          <CodeBlock text={CLI_INSTALL} />
          <Typography sx={{ ...text.secondary, marginTop: '8px' }}>
            cere login opens your browser to approve with your SSCP wallet, then keeps a token on this machine.
          </Typography>
          <CliLoginNote />
        </Section>
        <Section>
          <StepTitle no={2} title="Store your model key" />
          <Typography sx={{ ...text.body, marginBottom: '10px' }}>
            Saved once in your bucket as a secret. Every sandbox you allow can use it without seeing it.
          </Typography>
          <CodeBlock text={cliSecret(inferenceConfig.apiUrl)} />
        </Section>
        <Section>
          <StepTitle no={3} title="Run the example agent" />
          <Typography sx={{ ...text.body, marginBottom: '10px' }}>
            {`A LangGraph agent that answers questions about Python packages, on ${model}. It runs as the sandbox's command: its events stream to your terminal and the sandbox's Logs tab, and the sandbox ends when it finishes.`}
          </Typography>
          <Stack direction="row" spacing={1} marginBottom="10px">
            <Tab on={tab === 'cli'} onClick={() => setTab('cli')}>
              CLI
            </Tab>
            <Tab on={tab === 'python'} onClick={() => setTab('python')}>
              Python
            </Tab>
          </Stack>
          <CodeBlock text={tab === 'cli' ? commands.cli : commands.python} />
        </Section>
        <Section>
          <StepTitle no={4} title="See its answer" />
          <AgentRun since={since} />
        </Section>
        <Section>
          <StepTitle no={5} title="Bring your own agent" />
          <Typography sx={text.body}>
            Package your agent as an image: LangGraph, Claude Code or your own code. Allow the hosts it calls and store
            the keys it needs as secrets.
          </Typography>
          {docs && (
            <Stack direction="row" spacing={2} marginTop="10px">
              <Link href={docsConfig.page('/sandboxes/run-an-agent/')} target="_blank" rel="noopener">
                Run an agent in a sandbox
              </Link>
              <Link href={docsConfig.page('/sandboxes/credentials/')} target="_blank" rel="noopener">
                Credentials
              </Link>
            </Stack>
          )}
        </Section>
      </Stack>
      <Next
        label="Want to call models from your own code too?"
        onClick={() => onSwitch('inference')}
        action="Inference API"
      />
    </Box>
  );
});

const LEDE: Record<GuideId, string> = {
  inference: 'Open models behind the OpenAI and Anthropic APIs. Keep your SDK: change the base URL and the key.',
  agent:
    'Your code in an image, run in an isolated sandbox. It reaches only the hosts you allow, and its keys stay outside: the egress proxy adds them to its requests.',
};

/**
 * A guide over the page it was opened from (like Inference's quickstart), so
 * closing it lands back there. Deep link: `/home?guide=inference|agent`.
 */
export const GuideDialog = ({
  id,
  onClose,
  onSwitch,
}: {
  id: GuideId | null;
  onClose: () => void;
  onSwitch: (id: GuideId) => void;
}) => {
  const card = GUIDE_CARDS.find((g) => g.id === id);
  return (
    <Dialog open={!!card} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      {card && (
        <>
          <DialogTitle sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2 }}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <GuideIcon id={card.id} />
              <Box>
                <Typography component="span" display="block" sx={text.title}>
                  {card.title}
                </Typography>
                <Typography component="span" display="block" sx={{ ...text.secondary, fontWeight: 400 }}>
                  {LEDE[card.id]}
                </Typography>
              </Box>
            </Stack>
            <IconButton aria-label="Close" onClick={onClose} size="small">
              <CloseIcon fontSize="small" />
            </IconButton>
          </DialogTitle>
          <DialogContent dividers sx={{ backgroundColor: 'background.default' }}>
            {card.id === 'inference' ? (
              <InferenceGuideBody onSwitch={onSwitch} />
            ) : (
              <AgentGuideBody onSwitch={onSwitch} />
            )}
          </DialogContent>
        </>
      )}
    </Dialog>
  );
};
