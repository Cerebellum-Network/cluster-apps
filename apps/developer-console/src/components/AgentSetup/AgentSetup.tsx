import { Box, Button, Stack, Typography, styled } from '@cluster-apps/ui';
import { Link } from '@mui/material';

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

/**
 * "Set up your coding agent": the one line a developer pastes into Claude Code,
 * Codex or another coding agent, which fetches the docs' setup steps (the Cere
 * plugin, the cere CLI, the sign-in, a check that a sandbox can call a model).
 * Shown only on a network with docs (src/docs/docsConfig.ts).
 */
export const AgentSetupCard = ({ docs = docsConfig.url }: { docs?: string }) => {
  const [copied, copy] = useCopy();
  const prompt = agentSetupPrompt(docs);
  if (!prompt) return null;
  return (
    <Section title="Build with your coding agent">
      <Typography sx={text.secondary} marginBottom="12px">
        Using Claude Code, Codex or Cursor? Paste this line into it. It installs the Cere plugin and the cere CLI, signs
        you in here, and checks that your sandboxes can call models. Then ask it for the agent you need, such as a voice
        agent that transcribes in real time.
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
        <Prompt aria-label="Setup prompt">{prompt}</Prompt>
        <Button variant="contained" onClick={() => copy(prompt)} sx={{ flexShrink: 0, minWidth: 92 }}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Stack>
      <Box marginTop="10px" minHeight="20px">
        <Typography variant="caption" color="text.secondary" role="status" aria-live="polite">
          {copied ? 'Setup prompt copied. Paste it into your coding agent.' : ''}
        </Typography>
        {!copied && (
          <Link href={agentSetupGuide(docs)} target="_blank" rel="noopener" variant="caption">
            What it does
          </Link>
        )}
      </Box>
    </Section>
  );
};

/** The header's copy-the-setup-prompt button, on every page; nothing without docs. */
export const AgentSetupButton = ({ docs = docsConfig.url }: { docs?: string }) => {
  const [copied, copy] = useCopy();
  const prompt = agentSetupPrompt(docs);
  if (!prompt) return null;
  return (
    <Button
      variant="outlined"
      color="secondary"
      size="small"
      onClick={() => copy(prompt)}
      title={prompt}
      aria-live="polite"
      sx={{ borderRadius: '999px', whiteSpace: 'nowrap' }}
    >
      {copied ? 'Setup prompt copied' : 'Set up your coding agent'}
    </Button>
  );
};
