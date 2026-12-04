import type { ReactNode } from 'react';
import { Box, Typography } from '@cluster-apps/ui';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';

import { color, text } from '~/components/ui';

/** A confirmation modal: what will happen, then Cancel or the action. An error from the call stays inside it. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  disabled,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  /** The action cannot be taken yet. */
  disabled?: boolean;
  error?: { title: string; detail?: string } | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onClose={busy ? undefined : onCancel} fullWidth maxWidth="xs" aria-labelledby="confirm-title">
      <DialogTitle id="confirm-title" sx={{ ...text.title, paddingBottom: 1 }}>
        {title}
      </DialogTitle>
      <DialogContent>
        {children}
        {error && <ErrorNote error={error} />}
      </DialogContent>
      <DialogActions sx={{ padding: '8px 24px 20px' }}>
        <Button variant="outlined" color="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color={danger ? 'error' : 'primary'}
          onClick={onConfirm}
          disabled={busy || disabled}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** An error from a call, as a short block: what happened, then why. */
export function ErrorNote({ error }: { error: { title: string; detail?: string } }) {
  return (
    <Box
      role="alert"
      sx={{ marginTop: 2, padding: '10px 12px', borderRadius: '10px', backgroundColor: '#FBE9E7', color: color.danger }}
    >
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{error.title}</Typography>
      {error.detail && <Typography sx={{ fontSize: 12.5, wordBreak: 'break-word' }}>{error.detail}</Typography>}
    </Box>
  );
}

/** A note about what a change costs, like "Calls fail while it reloads". */
export function Note({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box sx={{ marginTop: 2, padding: '10px 12px', borderRadius: '10px', backgroundColor: color.warningTint }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: color.warning }}>{title}</Typography>
      {children && <Typography sx={{ fontSize: 12.5, color: '#7A3A10' }}>{children}</Typography>}
    </Box>
  );
}
