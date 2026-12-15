import { useState, type ReactNode } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { AccessTime, MoreHoriz, MoreTime, PlayArrow, Stop } from '@mui/icons-material';
import { Button, IconButton, Menu, MenuItem, Snackbar, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';

import { ApiError } from '~/api/client';
import { extendHost, removeHost, startHostAgain, stopHost, type CloudHost } from '~/api/cloud';
import { Facts, Mono, Status, color, text } from '~/components/ui';
import { ago, shortKey } from '~/format';
import { ConfirmDialog, Note } from '~/modelControl/ConfirmDialog';

import {
  canExtendBy,
  clockTime,
  estimateCost,
  EXTEND_CHOICES,
  EXTEND_DEFAULT,
  ttlLabel,
  describeCloudError,
  hostAddress,
  hasAction,
  hostStatusWords,
  minutesWords,
  preloadWords,
  hostTone,
  rateChip,
  statusChip,
  timeLeftMs,
  LOW_MINUTES,
  MINUTE,
  money,
} from './hosts';
import type { Cloud } from './useCloud';

/** A stopped host reads dimmer than the rest; its actions do not. */
export const isStopped = (h: CloudHost) => h.status === 'stopped';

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

/** The host's rate, as the chip under its name. */
export function RateChip({ h }: { h: CloudHost }) {
  return <Chip>{rateChip(h)}</Chip>;
}

/** The Status cell: a dot and one word, and under it the host's chip (time and cost, what it ran, or why it did not start). */
export function StatusCell({ h, cloud, removing }: { h: CloudHost; cloud: Cloud; removing?: boolean }) {
  if (removing) {
    // The operator is still deleting the machine; its run time and cost are the last known ones.
    return (
      <Box>
        <Status tone="warning">Removing…</Status>
        <Box sx={{ marginTop: '3px' }}>
          <Chip>{`Ran ${minutesWords(h.ran_minutes)} · ${money(h.total_cost)}`}</Chip>
        </Box>
      </Box>
    );
  }
  const stopped = isStopped(h);
  // A running host is up once its node has reported to the cluster.
  const joined = h.node_id !== null;
  const status = <Status tone={hostTone(h, joined)}>{hostStatusWords(h, joined)}</Status>;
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
  tip,
  onClick,
  disabled,
  tone = 'plain',
  children,
}: {
  label: string;
  /** What it does, in the tooltip; the label when absent. */
  tip?: string;
  onClick?: (el: HTMLElement) => void;
  disabled?: boolean;
  tone?: 'plain' | 'primary' | 'danger';
  children: ReactNode;
}) {
  const filled = tone === 'primary';
  return (
    <Tooltip title={tip ?? label}>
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
 * The Actions cell of a cloud host: exactly the actions the operator lists for
 * it. Extend, Stop and Start are buttons; Remove is in the menu with Copy node
 * ID. A host without `actions` gets none of them.
 */
/** `onChanged` reads the operator's hosts again. */
export function HostActions({ host, cloud, onChanged }: { host: CloudHost; cloud: Cloud; onChanged: () => void }) {
  const { api } = cloud;
  const [confirm, setConfirm] = useState<'stop' | 'remove' | 'extend' | null>(null);
  const [extendBy, setExtendBy] = useState(EXTEND_DEFAULT);
  const [busy, setBusy] = useState<'extend' | 'stop' | 'start' | 'remove' | null>(null);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const run = async (kind: 'extend' | 'stop' | 'start' | 'remove') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'extend') {
        await extendHost(api, host.id, extendBy);
        setConfirm(null);
        setDone(`Extended ${host.name} by ${ttlLabel(extendBy)}`);
      } else if (kind === 'stop') {
        await stopHost(api, host.id);
        setConfirm(null);
        setDone(`Stopping ${host.name}`);
      } else if (kind === 'start') {
        await startHostAgain(api, host.id);
        cloud.setNotice(null);
        setDone(`Starting ${host.name}`);
      } else {
        await removeHost(api, host.id);
        cloud.markRemoving(host);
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

  const leftMs = timeLeftMs(host.expires_at, cloud.now);
  const low = (leftMs ?? Infinity) < LOW_MINUTES * MINUTE;
  const maxMinutes = cloud.config?.max_ttl_minutes;
  const allowed = EXTEND_CHOICES.filter((m) => canExtendBy(m, leftMs, maxMinutes));
  const openExtend = () => {
    setExtendBy(allowed.includes(EXTEND_DEFAULT) ? EXTEND_DEFAULT : (allowed[allowed.length - 1] ?? EXTEND_DEFAULT));
    setError(null);
    setConfirm('extend');
  };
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
        {hasAction(host, 'extend') && (
          <IconAction
            label="Extend"
            tip="Add time before the host expires"
            tone={low ? 'primary' : 'plain'}
            disabled={busy !== null}
            onClick={openExtend}
          >
            <MoreTime />
          </IconAction>
        )}
        {hasAction(host, 'stop') && (
          <IconAction
            label="Stop"
            tip="The machine and its disks stay; GPU billing stops"
            tone="danger"
            disabled={busy !== null}
            onClick={() => setConfirm('stop')}
          >
            <Stop />
          </IconAction>
        )}
        {hasAction(host, 'start') && (
          <IconAction
            label="Start"
            tip="Start the stopped machine"
            tone="primary"
            disabled={busy !== null}
            onClick={() => run('start')}
          >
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
        {hasAction(host, 'remove') && (
          <Tooltip title="Delete the machine and stop billing" placement="left">
            <MenuItem
              onClick={() => {
                setAnchor(null);
                setConfirm('remove');
              }}
              sx={{ color: color.danger, fontSize: 13 }}
            >
              Remove
            </MenuItem>
          </Tooltip>
        )}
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
        <Typography sx={{ fontSize: 14 }}>The machine and its disks stay; GPU billing stops.</Typography>
        <Note title="Calls to models on this host fail until it starts again." />
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'extend'}
        title={`Extend ${host.name}`}
        confirmLabel="Extend"
        busy={busy === 'extend'}
        disabled={allowed.length === 0}
        error={error}
        onCancel={() => {
          setConfirm(null);
          setError(null);
        }}
        onConfirm={() => run('extend')}
      >
        <ToggleButtonGroup
          size="small"
          exclusive
          value={extendBy}
          onChange={(_, v: number | null) => v && setExtendBy(v)}
          aria-label="Extend by"
        >
          {EXTEND_CHOICES.map((m) => (
            <ToggleButton key={m} value={m} disabled={!allowed.includes(m)}>
              +{ttlLabel(m)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {allowed.length < EXTEND_CHOICES.length && (
          <Typography sx={{ ...text.caption, marginTop: 1 }}>
            {allowed.length === 0
              ? 'This host is at the longest run time.'
              : `Longer choices would pass the ${ttlLabel(maxMinutes ?? 0)} limit.`}
          </Typography>
        )}
        <Typography sx={{ fontSize: 14, marginTop: 1.5 }}>
          {allowed.includes(extendBy) && (
            <>
              Runs until{' '}
              <b>{clockTime((host.expires_at ? Date.parse(host.expires_at) : cloud.now) + extendBy * MINUTE)}</b>
              {host.price_per_hour > 0 && ' · '}
              {host.price_per_hour > 0 && <b>≈ +{money(estimateCost(host.price_per_hour, extendBy))}</b>}
            </>
          )}
        </Typography>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'remove'}
        title={`Remove ${host.name}?`}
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
        <Typography sx={{ fontSize: 14 }}>{removeWords(host)}</Typography>
        {isLiveHost(host) && <Note title="Its node leaves the cluster, and calls to models on it fail." />}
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

/** What Remove does to this host, in words: the machine is deleted and billing stops; a running host also says what it cost so far; a volume is mentioned only when the host has one. */
export function removeWords(h: Pick<CloudHost, 'status' | 'cost_so_far' | 'volume_id'>): string {
  const live = isLiveHost(h);
  return [
    'It deletes the machine and stops billing.',
    live ? `It cost ${money(h.cost_so_far)} so far.` : '',
    h.volume_id ? `The weights volume ${h.volume_id} stays for the next host.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** A host that is not stopped or failed: removing it takes a running machine away. */
export const isLiveHost = (h: Pick<CloudHost, 'status'>) => h.status !== 'stopped' && h.status !== 'failed';

/** The toast after a start that did not work. With no capacity it offers another host. */
export function HostNoticeToast({ cloud, onAddHost }: { cloud: Cloud; onAddHost: () => void }) {
  const notice = cloud.notice;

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
            {notice.capacity && (
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                onClick={() => {
                  cloud.setNotice(null);
                  onAddHost();
                }}
              >
                Rent a machine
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

/** An opened host: what was ordered and, once stopped, what it ran and cost. */
export function HostDetail({ h }: { h: CloudHost }) {
  const stopped = isStopped(h);
  return (
    <Stack spacing={1}>
      {stopped && (
        <Typography sx={text.secondary}>
          This host is stopped and does not bill for its GPUs. Start it to bring the same node back.
        </Typography>
      )}
      {h.status === 'failed' && h.error && (
        <Typography sx={{ ...text.secondary, color: color.danger }}>{h.error}</Typography>
      )}
      <Facts
        items={[
          ['Machine', h.label],
          ['Address', hostAddress(h) ?? '—'],
          [stopped ? 'Stopped' : 'Started', ago(stopped ? h.stopped_at : h.created_at)],
          ...(stopped
            ? ([['Ran', `${minutesWords(h.ran_minutes)} · ${money(h.total_cost)} in total`]] as [string, string][])
            : []),
          [stopped ? 'Model that was loaded' : 'Model to preload', preloadWords(h.preload)],
          ...(h.volume_id ? ([['Weights volume', h.volume_id]] as [string, string][]) : []),
          ['Node ID', h.node_id ? <Mono title={h.node_id}>{shortKey(h.node_id, 8, 6)}</Mono> : 'Not reported yet'],
          ...(stopped && h.key_released
            ? ([['Node key', 'Given to another host; starting may use a different node ID']] as [string, string][])
            : []),
        ]}
      />
    </Stack>
  );
}
