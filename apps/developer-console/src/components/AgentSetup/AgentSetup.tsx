import { useState } from 'react';
import { Box, Button, Stack, Typography, styled } from '@cluster-apps/ui';
import { Dialog, DialogContent, DialogTitle, IconButton, Link } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

import { useCopy } from '~/applications/Sandboxes/components/bits';
import { agentSetupGuide, agentSetupPrompt, docsConfig } from '~/docs/docsConfig';
import { color, mono, text } from '~/theme/tokens';
import { Section } from '../Section';

const Prompt = styled('code')(({ theme }) => ({
  display: 'block',
  flex: 1,
  minWidth: 0,
  padding: '10px 14px',
  borderRadius: 8,
  font: `13px/1.5 ${mono}`,
  color: color.text,
  backgroundColor: color.neutralFill,
  border: `1px solid ${theme.palette.divider}`,
  overflowWrap: 'anywhere',
  userSelect: 'all',
}));

const Steps = styled('ol')(({ theme }) => ({
  margin: 0,
  paddingLeft: theme.spacing(2.5),
  '& li': { marginBottom: theme.spacing(0.75) },
  '& li:last-of-type': { marginBottom: 0 },
}));

const Kbd = styled('code')({ font: `12.5px/1.5 ${mono}` });

/**
 * "Set up your coding agent": the one line a developer pastes into Claude Code,
 * Codex or Cursor. It makes the agent fetch the docs' setup steps
 * (<docs>/agent-setup.md: install the Cere plugin and the cere CLI, sign in
 * through this console, run one sandbox to check the account, report). The
 * prompt is shown, not only copied, with what happens after the paste: a copy
 * button alone leaves people asking "now what?". Shown only on a network with
 * docs (src/docs/docsConfig.ts).
 */
export const AgentSetupBody = ({ docs = docsConfig.url }: { docs?: string }) => {
  const [copied, copy] = useCopy();
  const prompt = agentSetupPrompt(docs);
  if (!prompt) return null;
  const guide = agentSetupGuide(docs);
  return (
    <Stack spacing={2}>
      <Typography sx={text.secondary}>
        Paste this line into Claude Code, Codex or Cursor, opened in your project folder or an empty one. Your agent
        then sets itself up to build and run agents on Cere with your account.
      </Typography>
      <Box>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
          <Prompt aria-label="Setup prompt">{prompt}</Prompt>
          <Button variant="contained" onClick={() => copy(prompt)} sx={{ flexShrink: 0, minWidth: 124 }}>
            {copied ? 'Copied' : 'Copy prompt'}
          </Button>
        </Stack>
        <Typography variant="caption" color="text.secondary" role="status" aria-live="polite" minHeight="20px">
          {copied ? 'Prompt copied. Now paste it into your coding agent.' : ''}
        </Typography>
      </Box>
      <Box>
        <Typography component="h3" fontWeight={600} marginBottom="6px">
          What happens next
        </Typography>
        <Steps>
          <li>
            <Typography variant="body2">Paste the line into your coding agent and send it.</Typography>
          </li>
          <li>
            <Typography variant="body2">
              The agent installs the Cere plugin and the <Kbd>cere</Kbd> command, then opens a tab of this console:
              approve the sign-in there with your wallet.
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              It runs one short test sandbox and reports &ldquo;Cere is set up&rdquo;. In Claude Code, run{' '}
              <Kbd>/reload-plugins</Kbd> when it asks.
            </Typography>
          </li>
          <li>
            <Typography variant="body2">
              Ask for the agent you need, for example &ldquo;I need a voice agent that streams a transcript in real time
              and tells me who said what.&rdquo; It builds it, runs it on Cere and shows you the proof.
            </Typography>
          </li>
        </Steps>
      </Box>
      <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
        <Link href={`${guide}#no-coding-agent-yet`} target="_blank" rel="noopener" variant="body2">
          No coding agent yet?
        </Link>
        <Link href={`${guide}#by-hand`} target="_blank" rel="noopener" variant="body2">
          Prefer to set it up by hand?
        </Link>
        <Link href={guide} target="_blank" rel="noopener" variant="body2">
          How it works
        </Link>
      </Stack>
    </Stack>
  );
};

/** The landing page's card: the prompt and its steps inline. Nothing on a network without docs. */
export const AgentSetupCard = ({ docs = docsConfig.url }: { docs?: string }) => {
  if (!agentSetupPrompt(docs)) return null;
  return (
    <Section title="Build with your coding agent">
      <AgentSetupBody docs={docs} />
    </Section>
  );
};

export const AgentSetupDialog = ({
  open,
  onClose,
  docs = docsConfig.url,
}: {
  open: boolean;
  onClose: () => void;
  docs?: string;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="agent-setup-title">
    <DialogTitle
      id="agent-setup-title"
      sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}
    >
      <Typography component="span" sx={text.title}>
        Set up your coding agent
      </Typography>
      <IconButton aria-label="Close" onClick={onClose} size="small">
        <CloseIcon fontSize="small" />
      </IconButton>
    </DialogTitle>
    <DialogContent dividers>{open && <AgentSetupBody docs={docs} />}</DialogContent>
  </Dialog>
);

/** The header's button, on every page: opens the dialog (it does not copy on its own). Nothing without docs. */
export const AgentSetupButton = ({ docs = docsConfig.url }: { docs?: string }) => {
  const [open, setOpen] = useState(false);
  if (!agentSetupPrompt(docs)) return null;
  return (
    <>
      <Button
        variant="outlined"
        color="secondary"
        size="small"
        onClick={() => setOpen(true)}
        sx={{ borderRadius: '999px', whiteSpace: 'nowrap' }}
      >
        Set up your coding agent
      </Button>
      <AgentSetupDialog open={open} onClose={() => setOpen(false)} docs={docs} />
    </>
  );
};
