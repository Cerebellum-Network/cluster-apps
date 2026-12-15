import { useMemo, useState } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button, Radio, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { ConsoleApi } from '~/api/client';
import { startHost, type CloudConfig } from '~/api/cloud';
import { color, Pill, text } from '~/components/ui';
import { ErrorNote } from '~/modelControl/ConfirmDialog';

import {
  accountLine,
  describeCloudError,
  estimateCost,
  defaultOffer,
  initialTtl,
  money,
  isRentable,
  gpuLine,
  knownPrice,
  showSpotTag,
  offersUnavailable,
  startWords,
  ttlLabel,
  ttlOptions,
  unavailableWords,
  weightsNote,
} from './hosts';

const refKey = (m: { bucket: string; name: string; version: string }) => `${m.bucket}/${m.name}/${m.version}`;

/**
 * The form that starts a host at an operator's cloud account: provider, machine
 * (the first with capacity is chosen to begin with), a model to preload and the expiry.
 * It sits inline on the Rent a machine page; `onStarted` moves on to My nodes.
 */
export function AddHostForm({
  api,
  config,
  onCancel,
  onStarted,
}: {
  api: ConsoleApi;
  config: CloudConfig;
  onCancel: () => void;
  onStarted: () => void;
}) {
  const providers = config.providers ?? [];
  const models = config.preload_models ?? [];
  const ttls = useMemo(
    () => ttlOptions(config.max_ttl_minutes, config.default_ttl_minutes),
    [config.max_ttl_minutes, config.default_ttl_minutes],
  );
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '');
  const provider = providers.find((p) => p.id === providerId);
  const [offerId, setOfferId] = useState<string | null>(() => defaultOffer(providers[0])?.id ?? null);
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
    } catch (e) {
      setError(describeCloudError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Box>
        {providers.length > 1 && (
          <>
            <Typography sx={{ fontSize: 13, fontWeight: 600, marginBottom: 1 }}>Cloud</Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={providerId}
              onChange={(_, v: string | null) => {
                if (!v) return;
                setProviderId(v);
                setOfferId(defaultOffer(providers.find((p) => p.id === v))?.id ?? null);
              }}
              aria-label="Provider"
            >
              {providers.map((p) => (
                <ToggleButton key={p.id} value={p.id}>
                  {p.name}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </>
        )}

        {accountLine(provider, knownPrice(offer)) && (
          <Typography sx={{ ...text.caption, marginTop: 1 }}>{accountLine(provider, knownPrice(offer))}</Typography>
        )}

        {offersUnavailable(provider) && (
          <Typography sx={{ ...text.secondary, marginTop: 1 }}>{offersUnavailable(provider)}</Typography>
        )}

        <Typography sx={{ fontSize: 13, fontWeight: 600, margin: '16px 0 8px' }}>Machine</Typography>
        <Box
          role="radiogroup"
          aria-label="Machine"
          sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}
        >
          {(provider?.offers ?? []).map((o) => {
            const on = o.id === offerId;
            const gone = !isRentable(o);
            const start = startWords(o.weights);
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
                  inputProps={{
                    'aria-label': knownPrice(o) ? `${o.label}, ${money(o.price_per_hour)} per hour` : o.label,
                  }}
                  sx={{ padding: '2px 6px' }}
                />
                <Box minWidth={0} sx={{ flex: 1 }}>
                  <Stack direction="row" justifyContent="space-between" gap={1}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{o.label}</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {knownPrice(o) ? `${money(o.price_per_hour)}/h` : '—'}
                    </Typography>
                  </Stack>
                  {gpuLine(o) && <Typography sx={text.caption}>{gpuLine(o)}</Typography>}
                  <Typography sx={text.caption}>
                    {[o.region, showSpotTag(o) ? 'spot' : ''].filter(Boolean).join(' · ')}
                  </Typography>
                  {gone ? (
                    <Typography sx={{ ...text.caption, color: color.danger }}>{unavailableWords(o)}</Typography>
                  ) : (
                    start && (
                      <Box sx={{ marginTop: 0.5 }}>
                        <Pill tone={o.weights?.start === 'warm' ? 'success' : 'neutral'}>{start}</Pill>
                      </Box>
                    )
                  )}
                  {!gone && weightsNote(o.weights) && (
                    <Typography sx={text.caption}>{weightsNote(o.weights)}</Typography>
                  )}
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
            label="Expires after"
            value={ttl}
            onChange={(e) => setTtl(Number(e.target.value))}
            SelectProps={{ native: true }}
            InputLabelProps={{ shrink: true }}
            inputProps={{ 'aria-label': 'Expires after' }}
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
      </Box>
      <Stack
        direction="row"
        alignItems="center"
        gap={1}
        sx={{ marginTop: 2.5, paddingTop: 1.5, borderTop: `1px solid ${color.border}` }}
      >
        <Typography sx={{ ...text.secondary, flex: 1 }}>
          {!offer ? (
            'Choose a machine.'
          ) : knownPrice(offer) ? (
            <>
              <b>≈ {money(estimateCost(offer.price_per_hour, ttl))}</b> for {ttl / 60} h
            </>
          ) : null}
        </Typography>
        <Button variant="outlined" color="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={submit} disabled={!offer || busy}>
          Start
        </Button>
      </Stack>
    </>
  );
}
