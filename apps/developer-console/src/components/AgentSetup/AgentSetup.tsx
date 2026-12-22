import { Box, Button, Typography } from '@cluster-apps/ui';
import { Link } from '@mui/material';

import { useCopy } from '~/hooks/useCopy';
import { agentSetupGuide, agentSetupPrompt, docsConfig } from '~/docs/docsConfig';
import { color, mono, text } from '~/theme/tokens';

/**
 * Home's one-row setup (as Runpod's): who it is for, one short line of what
 * happens, the prompt and Copy. "How it works" has the steps. Both name the
 * console's cluster (src/docs/docsConfig.ts). Nothing without docs.
 */
export const AgentSetupRow = ({
  docs = docsConfig.url,
  domain = docsConfig.domain,
}: {
  docs?: string;
  domain?: string;
}) => {
  const [copied, copy] = useCopy();
  const prompt = agentSetupPrompt(docs, domain);
  if (!prompt) return null;
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: { xs: 'wrap', md: 'nowrap' },
        alignItems: 'center',
        gap: '12px 16px',
        padding: '12px 16px',
        borderRadius: '12px',
        border: `1px solid ${color.border}`,
        backgroundColor: color.surface,
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.codeBg,
          color: color.codeText,
          font: `600 13px/1 ${mono}`,
        }}
      >
        {'>_'}
      </Box>
      <Box sx={{ minWidth: 220, flexShrink: 0 }}>
        <Typography sx={{ ...text.body, fontWeight: 600 }}>Using Claude Code, Cursor or Codex?</Typography>
        <Typography sx={text.secondary}>
          Paste one line into it and it sets up Cere for you.{' '}
          <Link href={agentSetupGuide(docs, domain)} target="_blank" rel="noopener" underline="hover">
            How it works
          </Link>
        </Typography>
      </Box>
      <Box
        component="code"
        aria-label="Setup prompt"
        sx={{
          flex: 1,
          minWidth: 0,
          padding: '8px 12px',
          borderRadius: '8px',
          font: `13px/1.5 ${mono}`,
          color: color.primaryDark,
          backgroundColor: color.primaryTint,
          border: `1px solid ${color.primary}33`,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          userSelect: 'all',
        }}
        title={prompt}
      >
        {`>_ ${prompt}`}
      </Box>
      <Button
        variant="outlined"
        color="secondary"
        onClick={() => copy(prompt)}
        sx={{ flexShrink: 0, minWidth: 84 }}
        aria-live="polite"
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </Box>
  );
};
