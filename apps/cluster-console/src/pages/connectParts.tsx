import { useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Logo, Stack, Typography } from '@cluster-apps/ui';
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
} from '@mui/material';

import { color, hairline, mono, text } from '~/components/ui';
import { config } from '~/config';
import { shortKey } from '~/format';
import { PROVIDER_HOME } from '~/session/role';

import { cap, type Row, type StepState } from './connectModel';

/** The connect page's frame: the header, the title, the three steps and the step at hand. */
export function ConnectFrame({
  title,
  lede,
  cluster,
  account,
  steps,
  alerts,
  children,
}: {
  title: string;
  lede: string;
  cluster?: string;
  /** The signed-in wallet; "" before sign-in. */
  account: string;
  steps: StepState[];
  /** What went wrong, one banner each. */
  alerts: { text: string; onClose?: () => void }[];
  children: ReactNode;
}) {
  return (
    <Box sx={{ minHeight: '100vh', backgroundColor: color.page }}>
      <Box
        component="header"
        sx={{
          height: 56,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          backgroundColor: color.surface,
          borderBottom: hairline,
        }}
      >
        <Logo>
          <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.15 }}>Cluster Console</Typography>
          <Typography sx={{ fontSize: 12, color: color.textTertiary, lineHeight: 1.2 }}>
            {cluster ?? 'Powered by Cere Network'}
          </Typography>
        </Logo>
        {account && (
          <Stack direction="row" spacing={2} alignItems="center">
            <Typography sx={{ ...text.secondary, fontFamily: mono }}>{shortKey(account)}</Typography>
            <Link component={RouterLink} to={PROVIDER_HOME} underline="hover" sx={{ fontSize: 13, fontWeight: 600 }}>
              Back to the console
            </Link>
          </Stack>
        )}
      </Box>
      <Box sx={{ maxWidth: 760, mx: 'auto', px: { xs: 2, sm: 3 }, py: 5 }}>
        <Typography component="h1" sx={{ fontSize: 28, lineHeight: '34px', fontWeight: 700 }}>
          {title}
        </Typography>
        <Typography sx={{ ...text.body, color: color.textSecondary, mt: 0.75 }}>{lede}</Typography>
        <Steps states={steps} />
        {alerts.map((a) => (
          <Alert key={a.text} severity="error" sx={{ mb: 2 }} onClose={a.onClose}>
            {a.text}
          </Alert>
        ))}
        <Box
          component="section"
          sx={{ backgroundColor: color.surface, border: hairline, borderRadius: '16px', p: '22px 24px' }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}

const STEPS = ['Set up a node', 'Sign in', 'Start earning'];

/** The three steps, in a row; the current one in the primary colour. */
function Steps({ states }: { states: StepState[] }) {
  return (
    <Box
      component="ol"
      aria-label="Steps"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.5,
        p: 0,
        m: '24px 0',
      }}
    >
      {STEPS.map((label, i) => {
        const s = states[i];
        return (
          <Box
            component="li"
            key={label}
            aria-current={s === 'now' ? 'step' : undefined}
            sx={{ display: 'flex', alignItems: 'center', gap: 1, listStyle: 'none' }}
          >
            {i > 0 && (
              <Box
                aria-hidden
                sx={{
                  display: { xs: 'none', sm: 'block' },
                  width: 48,
                  height: 2,
                  backgroundColor: s === 'later' ? color.border : color.success,
                }}
              />
            )}
            <Box
              aria-hidden
              sx={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                fontSize: 12,
                fontWeight: 700,
                color: s === 'later' ? color.textSecondary : '#fff',
                backgroundColor: s === 'done' ? color.success : s === 'now' ? color.primary : color.neutralFill,
              }}
            >
              {s === 'done' ? '✓' : i + 1}
            </Box>
            <Typography
              sx={{
                fontSize: 13,
                fontWeight: 600,
                color: s === 'now' ? color.primaryDark : s === 'done' ? color.text : color.textSecondary,
              }}
            >
              {label}
              <Box component="span" sx={{ position: 'absolute', left: -9999 }}>
                {s === 'done' ? ' (done)' : s === 'now' ? ' (current)' : ''}
              </Box>
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

/** The command on a dark strip, with Copy; null while the code is being made. */
export function CommandBox({
  command,
  expires,
  onNewCode,
}: {
  command: string | null;
  expires?: string;
  onNewCode: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [explain, setExplain] = useState(false);
  return (
    <Box sx={{ mt: 2 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'stretch',
          borderRadius: '10px',
          overflow: 'hidden',
          backgroundColor: color.codeBg,
        }}
      >
        <Box
          component="code"
          sx={{
            flex: 1,
            p: '12px 14px',
            fontFamily: mono,
            fontSize: 13,
            color: color.codeText,
            overflowX: 'auto',
            whiteSpace: 'nowrap',
          }}
        >
          {command ?? 'Making a code…'}
        </Box>
        <Button
          disabled={!command}
          onClick={() => {
            if (!command) return;
            void navigator.clipboard.writeText(command).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
          sx={{ borderRadius: 0, px: 2.5, color: '#fff', borderLeft: '1px solid #ffffff22', fontWeight: 700 }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Box>
      <Typography sx={{ ...text.caption, mt: 0.75 }}>
        The code in it works once
        {expires
          ? `, until ${new Date(expires).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
          : ''}
        . <TextButton onClick={onNewCode}>Get a new code</TextButton>
        {' · '}
        <TextButton onClick={() => setExplain(true)}>What does this command do?</TextButton>
      </Typography>
      <CommandDialog open={explain} onClose={() => setExplain(false)} />
    </Box>
  );
}

export function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Link
      component="button"
      type="button"
      onClick={onClick}
      sx={{ fontSize: 'inherit', fontWeight: 600, verticalAlign: 'baseline' }}
    >
      {children}
    </Link>
  );
}

/** What install.sh and the agent do (ddc-node cluster/provider-agent), step by step. */
function CommandDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="command-title">
      <DialogTitle id="command-title" sx={{ ...text.title, pb: 1 }}>
        What the command does
      </DialogTitle>
      <DialogContent>
        <Box component="ol" sx={{ ...text.body, m: 0, pl: 2.5, '& li': { mb: 1 } }}>
          <li>Checks the machine: Linux, processor, memory and free ports. It installs Docker if there is none.</li>
          <li>Makes the node’s key. It stays on the machine.</li>
          <li>
            Starts the node and its agents in Docker, and a system service that reports to the cluster every minute.
          </li>
          <li>The cluster then checks the node from outside: its address, its ports and its key.</li>
        </Box>
        <Typography sx={{ ...text.secondary, mt: 1.5 }}>
          It needs sudo to do this. It sends the cluster only what this page shows: the machine’s name, address,
          hardware and free disk, the node’s version, and what is wrong with them.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button href={`${config.consoleBackendUrl}/install.sh`} target="_blank" rel="noreferrer" variant="outlined">
          Read the script
        </Button>
        <Button variant="contained" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Who puts the deposit down, and where it goes back to. */
export function DepositDialog({ open, amount, onClose }: { open: boolean; amount?: string; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="deposit-title">
      <DialogTitle id="deposit-title" sx={{ ...text.title, pb: 1 }}>
        How the deposit works
      </DialogTitle>
      <DialogContent>
        <Typography sx={text.body}>
          Every node in a cluster has a deposit{amount ? ` (${amount} here)` : ''} behind it on the blockchain. It is a
          promise that the node does its work.
        </Typography>
        <Typography sx={{ ...text.body, mt: 1.5 }}>
          The cluster puts it down for your node from its own account. It is never on your wallet, and you owe nothing
          for it.
        </Typography>
        <Typography sx={{ ...text.body, mt: 1.5 }}>
          When the node leaves the cluster, the deposit unlocks after the blockchain’s unbonding period and goes back to
          the cluster.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="contained" onClick={onClose}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const PILL: Record<Row['state'], [string, string, string] | null> = {
  wait: null,
  none: null,
  run: ['In progress', color.primaryDark, color.primaryTint],
  act: ['Your move', color.primaryDark, color.primaryTint],
  ok: ['Passed', color.success, color.successTint],
  fail: ['To fix', color.danger, '#FBE9E7'],
};

/** Rows with an icon, a title, what happened, a fix when one failed, and the state on the right. */
export function Checklist({
  rows,
  done = 'Passed',
  action,
}: {
  rows: Row[];
  /** What a finished row says. */
  done?: string;
  action?: (r: Row) => ReactNode;
}) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: '16px 0 0' }}>
      {rows.map((r) => {
        const pill = PILL[r.state];
        return (
          <Box
            component="li"
            key={r.key}
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 1.5,
              py: 1.5,
              borderTop: hairline,
              '&:first-of-type': { borderTop: 0 },
            }}
          >
            <Icon state={r.state} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{r.title}</Typography>
              <Typography sx={{ ...text.secondary, mt: 0.25, overflowWrap: 'anywhere' }}>{r.detail}</Typography>
              {r.fix && (
                <Typography
                  sx={{
                    fontSize: 13,
                    mt: 0.75,
                    p: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: color.warningTint,
                    color: color.text,
                  }}
                >
                  {r.fix}
                </Typography>
              )}
            </Box>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
              {action?.(r)}
              {pill ? (
                <Box
                  component="span"
                  sx={{
                    fontSize: 12,
                    fontWeight: 600,
                    px: 1,
                    py: '3px',
                    borderRadius: '999px',
                    color: pill[1],
                    backgroundColor: pill[2],
                  }}
                >
                  {r.state === 'ok' ? done : pill[0]}
                </Box>
              ) : (
                <Typography sx={text.caption}>{r.state === 'none' ? 'Not checked' : 'Waiting'}</Typography>
              )}
            </Stack>
          </Box>
        );
      })}
    </Box>
  );
}

function Icon({ state }: { state: Row['state'] }) {
  const base = {
    width: 20,
    height: 20,
    borderRadius: '50%',
    flexShrink: 0,
    mt: '1px',
    display: 'grid',
    placeItems: 'center',
  };
  if (state === 'run')
    return <CircularProgress size={18} thickness={5} sx={{ mt: '2px', flexShrink: 0 }} aria-label="In progress" />;
  if (state === 'ok')
    return (
      <Box aria-hidden sx={{ ...base, backgroundColor: color.success, color: '#fff', fontSize: 12, fontWeight: 700 }}>
        ✓
      </Box>
    );
  if (state === 'fail')
    return (
      <Box aria-hidden sx={{ ...base, backgroundColor: color.danger, color: '#fff', fontSize: 12, fontWeight: 700 }}>
        !
      </Box>
    );
  if (state === 'none')
    return (
      <Box aria-hidden sx={{ ...base, color: color.textTertiary, fontSize: 14, fontWeight: 700 }}>
        –
      </Box>
    );
  return <Box aria-hidden sx={{ ...base, border: `2px solid ${state === 'act' ? color.primary : color.border}` }} />;
}

/** The machine passed; its checks open under the note. */
export function Passed({ name, rows }: { name: string; rows: Row[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Box
      role="status"
      sx={{
        p: '12px 14px',
        mb: 2.5,
        borderRadius: '10px',
        backgroundColor: color.successTint,
        border: `1px solid ${color.success}33`,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography sx={{ color: color.success, fontWeight: 700 }}>✓</Typography>
        <Typography sx={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{cap(name)} passed every check.</Typography>
        <Box sx={{ fontSize: 13 }}>
          <TextButton onClick={() => setOpen((o) => !o)}>{open ? 'Hide the checks' : 'See the checks'}</TextButton>
        </Box>
      </Stack>
      {open && <Checklist rows={rows} />}
    </Box>
  );
}

/** Nothing more to do here: why, and the way back when signed in. */
export function Ended({ title, body, signedIn = true }: { title: string; body: string; signedIn?: boolean }) {
  return (
    <Box>
      <Typography component="h2" sx={text.title}>
        {title}
      </Typography>
      <Typography sx={{ ...text.body, color: color.textSecondary, mt: 1 }}>{body}</Typography>
      {signedIn && (
        <Button component={RouterLink} to="/provider/nodes" variant="outlined" sx={{ mt: 2 }}>
          Back to My nodes
        </Button>
      )}
    </Box>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center">
      <CircularProgress size={18} />
      <Typography sx={text.secondary}>{label}</Typography>
    </Stack>
  );
}
