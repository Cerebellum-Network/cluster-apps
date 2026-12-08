import { Alert, LoadingButton, Stack, Typography } from '@cluster-apps/ui';
import Reporting from '@cluster-apps/reporting';
import { observer } from 'mobx-react-lite';
import { useState } from 'react';

import { useAccount } from '~/hooks';

/**
 * Shown where storage is read while the gateway credential has lapsed and the
 * wallet would ask for the passkey to mint a new one (a reload drops its keys).
 * Nothing signs until Continue: the page shows the buckets as last read here.
 */
export const StorageContinue = observer(function StorageContinue({ spaced = false }: { spaced?: boolean }) {
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!account.storageNeedsSigning) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await account.connectStorage();
    } catch (e) {
      Reporting.error(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Alert
      severity="info"
      sx={spaced ? { marginBottom: '20px' } : undefined}
      action={
        <LoadingButton size="small" variant="contained" loading={busy} onClick={go}>
          Continue
        </LoadingButton>
      }
    >
      <Stack spacing="4px">
        <Typography variant="body2">
          Your storage needs a 30-day access key your SSCP wallet signs. It asks for your passkey once.
        </Typography>
        {error && (
          <Typography variant="caption" color="error">
            {error}
          </Typography>
        )}
      </Stack>
    </Alert>
  );
});
