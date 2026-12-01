import { useState, type ReactNode } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { AccessTime, MoreHoriz, MoreTime, PlayArrow, Stop } from '@mui/icons-material';
import { Button, IconButton, Menu, MenuItem, Snackbar, Tooltip } from '@mui/material';

import { ApiError } from '~/api/client';
import { extendHost, removeHost, startHostAgain, stopHost, type CloudHost } from '~/api/cloud';
import { Status, UpStatus, color } from '~/components/ui';
import { ConfirmDialog, Note } from '~/modelControl/ConfirmDialog';
import type { NodeRow } from '~/pages/inferenceNodes';
import { useSession } from '~/session/SessionProvider';

import {
  canExtend,
  canRemove,
  canStart,
  describeCloudError,
  hostStatusWords,
  hostTone,
  onDemandOffer,
  providerName,
  statusChip,
  tierChip,
  timeLeftMs,
  LOW_MINUTES,
  MINUTE,
} from './hosts';
import type { Cloud } from './useCloud';

const EXTEND_MINUTES = 60;

/** A row of a stopped host reads dimmer than the rest; its actions do not. */
export const isStoppedRow = (r: NodeRow) => r.cloud?.status === 'stopped';

export function Dim({ on, children }: { on: boolean; children: ReactNode }) {
  return <Box sx={on ? { opacity: 0.55 } : undefined}>{children}</Box>;
}

type ChipTone = 'neutral' | 'warn' | 'danger';
const CHIP: Record<ChipTone, { fg: string; bg: string }> = {
  neutral: { fg: color.textSecondary, bg: color.neutralFill },
  warn: { fg: color.warning, bg: color.warningTint },
  danger: { fg: color.danger, bg: '#FBE9E7' },
};

/** The small chip under a cell's main word. With a tooltip it takes focus, so the full text is reachable by keyboard. */
function Chip({
  children,
  tone = 'neutral',
  clock,
  tip,
}: {
  children: ReactNode;
  tone?: ChipTone;
  clock?: boolean;
  tip?: string;
}) {
  const chip = (
    <Box
      component="span"
      tabIndex={tip ? 0 : undefined}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        height: 18,
        padding: '0 7px',
        borderRadius: '999px',
        fontSize: '11.5px',
        fontWeight: 600,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color: CHIP[tone].fg,
        backgroundColor: CHIP[tone].bg,
        '&:focus-visible': { outline: `2px solid ${color.primary}`, outlineOffset: '1px' },
      }}
    >
      {clock && <AccessTime aria-hidden sx={{ fontSize: 12 }} />}
      {children}
    </Box>
  );
  return tip ? <Tooltip title={tip}>{chip}</Tooltip> : chip;
}

/** The Provider cell: the provider's name and, for a cloud host, one chip with its tier and rate. */
export function ProviderCell({ r, cloud }: { r: NodeRow; cloud: Cloud }) {
  const h = r.cloud;
  const name = r.provider ?? (h ? providerName(cloud.config?.providers, h.provider) : null);
  return (
    <Box>
      <Typography sx={{ fontSize: 13 }}>
        {name ?? <Box sx={{ color: color.textTertiary }}>Not reported</Box>}
      </Typography>
      {h && (
        <Box sx={{ marginTop: '3px' }}>
          <Chip>{tierChip(h)}</Chip>
        </Box>
      )}
    </Box>
  );
}

/** The Status cell: a dot and one word, and under it the host's chip (time and cost, what it ran, or why it did not start). */
export function StatusCell({ r, cloud }: { r: NodeRow; cloud: Cloud }) {
  const h = r.cloud;
  if (!h) return <UpStatus up={r.up} />;
  const stopped = h.status === 'stopped';
  const status =
    r.pending || stopped || h.status === 'failed' || h.status === 'stopping' ? (
      <Status tone={hostTone(h, !r.pending)}>{hostStatusWords(h, !r.pending)}</Status>
    ) : (
      <UpStatus up={r.up} />
    );
  const chip = statusChip(h, cloud.now);
  const notice = cloud.notice?.hostId === h.id ? cloud.notice : null;
  return (
    <Box>
      <Dim on={stopped}>{status}</Dim>
      {(notice || chip) && (
        <Box sx={{ marginTop: '3px' }}>
          {notice ? (
            <Chip tone="danger" tip={notice.detail ?? notice.title}>
              {notice.capacity ? 'No capacity' : notice.title}
            </Chip>
          ) : (
            chip && (
              <Dim on={stopped}>
                <Chip tone={chip.warn ? 'warn' : 'neutral'} clock={chip.clock}>
                  {chip.text}
                </Chip>
              </Dim>
            )
          )}
        </Box>
      )}
    </Box>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  tone = 'plain',
  children,
}: {
  label: string;
  onClick?: (el: HTMLElement) => void;
  disabled?: boolean;
  tone?: 'plain' | 'primary' | 'danger';
  children: ReactNode;
}) {
  const filled = tone === 'primary';
  return (
    <Tooltip title={label}>
      <span>
        <IconButton
          aria-label={label}
          onClick={(e) => onClick?.(e.currentTarget)}
          disabled={disabled}
          aria-haspopup={label === 'More' ? 'menu' : undefined}
          sx={{
            width: 28,
            height: 28,
            borderRadius: '8px',
            border: `1px solid ${filled ? color.primary : color.border}`,
            color: filled ? '#fff' : tone === 'danger' ? color.danger : color.textSecondary,
            backgroundColor: filled ? color.primary : color.surface,
            '&:hover': { backgroundColor: filled ? color.primaryDark : color.inset },
            '& svg': { fontSize: 18 },
          }}
        >
          {children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/**
 * The Actions cell of a cloud host: Extend 1 h and Stop while it runs, Start
 * again once stopped, and a menu with Remove from list and Copy node ID. A row
 * that is not a cloud host has an empty cell.
 */
/** `onChanged` reads the hosts and the nodes again: a host that stopped or started changes both. */
export function HostActions({ r, cloud, onChanged }: { r: NodeRow; cloud: Cloud; onChanged: () => void }) {
  const host = r.cloud;
  const { api } = useSession();
  const [confirm, setConfirm] = useState<'stop' | 'remove' | null>(null);
  const [busy, setBusy] = useState<'extend' | 'stop' | 'start' | 'remove' | null>(null);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!host) return null;

  const run = async (kind: 'extend' | 'stop' | 'start' | 'remove') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'extend') {
        await extendHost(api, host.id, EXTEND_MINUTES);
        setDone(`Extended ${host.name} by 1 h`);
      } else if (kind === 'stop') {
        await stopHost(api, host.id);
        setConfirm(null);
        setDone(`Stopping ${host.name}`);
      } else if (kind === 'start') {
        await startHostAgain(api, host.id);
        cloud.setNotice(null);
        setDone(`Starting ${host.name} again`);
      } else {
        await removeHost(api, host.id);
        setConfirm(null);
        setDone(`Removed ${host.name} from the list`);
      }
      onChanged();
    } catch (e) {
      const words = describeCloudError(e);
      if (kind === 'start') {
        const noCapacity = e instanceof ApiError && e.code === 'no_capacity';
        cloud.setNotice({
          hostId: host.id,
          title: words.title,
          detail: e instanceof ApiError ? e.message : words.detail,
          capacity: noCapacity,
        });
      } else {
        setError(words);
      }
    } finally {
      setBusy(null);
    }
  };

  const low = (timeLeftMs(host.expires_at, cloud.now) ?? Infinity) < LOW_MINUTES * MINUTE;
  const copyNodeId = async () => {
    setAnchor(null);
    if (!host.node_id) return;
    try {
      await navigator.clipboard.writeText(host.node_id);
      setDone('Copied the node ID');
    } catch {
      setDone('Could not copy the node ID');
    }
  };

  return (
    <Box onClick={(e) => e.stopPropagation()} sx={{ cursor: 'default' }}>
      <Stack direction="row" gap="6px" justifyContent="flex-end" alignItems="center">
        {canExtend(host) && (
          <>
            <IconAction
              label="Extend 1 h"
              tone={low ? 'primary' : 'plain'}
              disabled={busy !== null}
              onClick={() => run('extend')}
            >
              <MoreTime />
            </IconAction>
            <IconAction label="Stop host" tone="danger" disabled={busy !== null} onClick={() => setConfirm('stop')}>
              <Stop />
            </IconAction>
          </>
        )}
        {canStart(host) && (
          <IconAction label="Start again" tone="primary" disabled={busy !== null} onClick={() => run('start')}>
            <PlayArrow />
          </IconAction>
        )}
        <IconAction label="More" onClick={(el) => setAnchor(el)}>
          <MoreHoriz />
        </IconAction>
      </Stack>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 180 } } }}
      >
        <Tooltip title={canRemove(host) ? '' : 'Stop the host first'} placement="left">
          <span>
            <MenuItem
              disabled={!canRemove(host)}
              onClick={() => {
                setAnchor(null);
                setConfirm('remove');
              }}
              sx={{ color: color.danger, fontSize: 13 }}
            >
              Remove from list
            </MenuItem>
          </span>
        </Tooltip>
        <MenuItem disabled={!host.node_id} onClick={copyNodeId} sx={{ fontSize: 13 }}>
          Copy node ID
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirm === 'stop'}
        title={`Stop ${host.name}?`}
        confirmLabel="Stop host"
        danger
        busy={busy === 'stop'}
        error={error}
        onCancel={() => {
          setConfirm(null);
          setError(null);
        }}
        onConfirm={() => run('stop')}
      >
        <Typography sx={{ fontSize: 14 }}>
          The machine stops and billing for its GPUs stops. Its weights volume is kept, so starting it again is fast.
        </Typography>
        <Note title="Calls to models on this host fail until it starts again." />
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'remove'}
        title="Remove stopped host"
        confirmLabel="Remove"
        danger
        busy={busy === 'remove'}
        error={error}
        onCancel={() => {
          setConfirm(null);
          setError(null);
        }}
        onConfirm={() => run('remove')}
      >
        <Typography sx={{ fontSize: 14 }}>
          Remove {host.name} from the list? Nothing is running; the weights volume stays at the provider and the next
          host can use it.
        </Typography>
      </ConfirmDialog>
      {error && !confirm && (
        <Snackbar
          open
          autoHideDuration={8000}
          onClose={() => setError(null)}
          message={`${error.title}. ${error.detail ?? ''}`}
        />
      )}
      <Snackbar open={!!done} autoHideDuration={5000} onClose={() => setDone(null)} message={done} />
    </Box>
  );
}

/** The toast after a start that did not work. With no capacity it offers the same provider's on-demand offer, or another host. */
export function HostNoticeToast({ cloud, onChanged }: { cloud: Cloud; onChanged: () => void }) {
  const { api } = useSession();
  const notice = cloud.notice;
  const host: CloudHost | undefined = notice ? cloud.hosts.find((h) => h.id === notice.hostId) : undefined;
  const onDemand = host && notice?.capacity ? onDemandOffer(cloud.config?.providers, host) : null;
  const [busy, setBusy] = useState(false);

  const startOnDemand = async () => {
    if (!host || !onDemand) return;
    setBusy(true);
    try {
      await startHostAgain(api, host.id, { offer_id: onDemand.id });
      cloud.setNotice(null);
      onChanged();
    } catch (e) {
      const words = describeCloudError(e);
      cloud.setNotice({
        hostId: host.id,
        title: words.title,
        detail: e instanceof ApiError ? e.message : words.detail,
        capacity: e instanceof ApiError && e.code === 'no_capacity',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Snackbar
      open={!!notice}
      onClose={(_, why) => why !== 'clickaway' && cloud.setNotice(null)}
      message={
        notice ? (notice.capacity ? (notice.detail ?? notice.title) : `${notice.title}. ${notice.detail ?? ''}`) : ''
      }
      action={
        notice && (
          <Stack direction="row" gap={1}>
            {onDemand && (
              <Button size="small" variant="contained" disabled={busy} onClick={startOnDemand}>
                Start on-demand
              </Button>
            )}
            {notice.capacity && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                onClick={() => {
                  cloud.setNotice(null);
                  cloud.setAddOpen(true);
                }}
              >
                Add host
              </Button>
            )}
            {!notice.capacity && (
              <Button size="small" color="inherit" onClick={() => cloud.setNotice(null)}>
                Close
              </Button>
            )}
          </Stack>
        )
      }
    />
  );
}
