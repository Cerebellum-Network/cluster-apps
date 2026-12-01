import { useMemo, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Radio,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';

import { startHost, type CloudConfig } from '~/api/cloud';
import { color, text } from '~/components/ui';
import { ErrorNote } from '~/modelControl/ConfirmDialog';
import { useSession } from '~/session/SessionProvider';

import {
  accountLine,
  describeCloudError,
  estimateCost,
  initialTtl,
  money,
  offersUnavailable,
  ttlLabel,
  ttlOptions,
} from './hosts';

const refKey = (m: { bucket: string; name: string; version: string }) => `${m.bucket}/${m.name}/${m.version}`;

function AddHostBody({
  config,
  onClose,
  onStarted,
}: {
  config: CloudConfig;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { api } = useSession();
  const providers = config.providers ?? [];
  const models = config.preload_models ?? [];
  const ttls = useMemo(
    () => ttlOptions(config.max_ttl_minutes, config.default_ttl_minutes),
    [config.max_ttl_minutes, config.default_ttl_minutes],
  );
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '');
  const provider = providers.find((p) => p.id === providerId);
  const [offerId, setOfferId] = useState<string | null>(null);
  const offer = provider?.offers.find((o) => o.id === offerId) ?? null;
  const [model, setModel] = useState('');
  const [ttl, setTtl] = useState(() => initialTtl(ttls, config.default_ttl_minutes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);

  const submit = async () => {
    if (!provider || !offer) return;
    const chosen = models.find((m) => refKey(m) === model);
    setBusy(true);
    setError(null);
    try {
      await startHost(api, {
        provider: provider.id,
        offer_id: offer.id,
        ttl_minutes: ttl,
        preload: chosen ? [{ model: chosen }] : [],
      });
      onStarted();
      onClose();
    } catch (e) {
      setError(describeCloudError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogTitle id="add-host-title" sx={text.title}>
        Add a cloud host
      </DialogTitle>
      <DialogContent dividers sx={{ padding: '18px 22px' }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600, marginBottom: 1 }}>Provider</Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={providerId}
          onChange={(_, v: string | null) => {
            if (!v) return;
            setProviderId(v);
            setOfferId(null);
          }}
          aria-label="Provider"
        >
          {providers.map((p) => (
            <ToggleButton key={p.id} value={p.id}>
              {p.name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        {accountLine(provider, offer?.price_per_hour ?? null) && (
          <Typography sx={{ ...text.caption, marginTop: 1 }}>
            {accountLine(provider, offer?.price_per_hour ?? null)}
          </Typography>
        )}

        {offersUnavailable(provider) && (
          <Typography sx={{ ...text.secondary, marginTop: 1 }}>{offersUnavailable(provider)}</Typography>
        )}

        <Typography sx={{ fontSize: 13, fontWeight: 600, margin: '20px 0 8px' }}>Machine</Typography>
        <Box
          role="radiogroup"
          aria-label="Machine"
          sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}
        >
          {(provider?.offers ?? []).map((o) => {
            const on = o.id === offerId;
            const gone = o.available === false;
            return (
              <Box
                key={o.id}
                component="label"
                sx={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 0.5,
                  padding: '10px 12px 10px 4px',
                  borderRadius: '10px',
                  cursor: gone ? 'not-allowed' : 'pointer',
                  opacity: gone ? 0.55 : 1,
                  border: `1px solid ${on ? color.primary : color.border}`,
                  backgroundColor: on ? color.primaryTint : color.surface,
                  '&:focus-within': { outline: `2px solid ${color.primary}`, outlineOffset: '1px' },
                }}
              >
                <Radio
                  size="small"
                  checked={on}
                  disabled={gone}
                  onChange={() => setOfferId(o.id)}
                  value={o.id}
                  inputProps={{ 'aria-label': `${o.label}, ${money(o.price_per_hour)} per hour` }}
                  sx={{ padding: '2px 6px' }}
                />
                <Box minWidth={0} sx={{ flex: 1 }}>
                  <Stack direction="row" justifyContent="space-between" gap={1}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{o.label}</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {money(o.price_per_hour)}/h
                    </Typography>
                  </Stack>
                  <Typography sx={text.caption}>
                    {o.gpu_count} × {o.gpu} · {o.vram_gb} GB VRAM each
                  </Typography>
                  <Typography sx={text.caption}>{o.region}</Typography>
                  {gone && <Typography sx={{ ...text.caption, color: color.danger }}>No capacity right now</Typography>}
                </Box>
              </Box>
            );
          })}
          {provider && provider.offers.length === 0 && !provider.error && (
            <Typography sx={text.secondary}>This provider has no machine on offer.</Typography>
          )}
        </Box>

        <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} sx={{ marginTop: 2.5 }}>
          <TextField
            select
            fullWidth
            size="small"
            label="Model to preload, optional"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            SelectProps={{ native: true }}
            InputLabelProps={{ shrink: true }}
            inputProps={{ 'aria-label': 'Model to preload' }}
            helperText="Loaded on the host once its node joins the cluster."
          >
            <option value="">None</option>
            {models.map((m) => (
              <option key={refKey(m)} value={refKey(m)}>
                {m.name} {m.version}
              </option>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Auto-stop after"
            value={ttl}
            onChange={(e) => setTtl(Number(e.target.value))}
            SelectProps={{ native: true }}
            InputLabelProps={{ shrink: true }}
            inputProps={{ 'aria-label': 'Auto-stop after' }}
            sx={{ minWidth: 150 }}
          >
            {ttls.map((m) => (
              <option key={m} value={m}>
                {ttlLabel(m)}
              </option>
            ))}
          </TextField>
        </Stack>
        {error && <ErrorNote error={error} />}
      </DialogContent>
      <DialogActions sx={{ padding: '12px 24px' }}>
        <Typography sx={{ ...text.secondary, flex: 1 }}>
          {offer ? (
            <>
              <b>≈ {money(estimateCost(offer.price_per_hour, ttl))}</b> for {ttl / 60} h
            </>
          ) : (
            'Choose a machine.'
          )}
        </Typography>
        <Button variant="outlined" color="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={submit} disabled={!offer || busy}>
          Start
        </Button>
      </DialogActions>
    </>
  );
}

/** "Add host" for the Inference nodes panel: opens a modal to start a GPU machine at a cloud provider. */
export function AddHostButton({
  config,
  onStarted,
  open,
  onOpenChange,
}: {
  config: CloudConfig;
  onStarted: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const setOpen = onOpenChange;
  const none = (config.providers ?? []).length === 0;
  return (
    <>
      <Button size="small" variant="contained" disabled={none} onClick={() => setOpen(true)}>
        Add host
      </Button>
      {open && (
        <Dialog open fullWidth maxWidth="sm" onClose={() => setOpen(false)} aria-labelledby="add-host-title">
          <AddHostBody config={config} onClose={() => setOpen(false)} onStarted={onStarted} />
        </Dialog>
      )}
    </>
  );
}
