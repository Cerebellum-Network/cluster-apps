import { Box, Button, Stack, Typography } from '@cluster-apps/ui';
import { Dialog, DialogContent, DialogTitle, IconButton, Link } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { cardCreditStrip, planLine, trialCreditsReceived } from '~/billing/plans';
import {
  useBalance,
  useLateDeposits,
  usePayments,
  usePlans,
  usePrices,
  useProfile,
  useStatements,
} from '~/billing/useBilling';
import { pricesPart, pricingByModel, useMeterKey, useMonthInference } from '~/billing/useMonthUsage';
import { monthOf } from '~/billing/usage';
import { useCompute } from '~/compute/ComputeProvider';
import { useSandboxes } from '~/compute/hooks';
import { useAccount } from '~/hooks';
import { useModels } from '~/inference/useInference';
import { useUsageData } from '~/inference/useUsage';
import { AgentSetupRow, PageHeader } from '~/components';
import { color, text } from '~/theme/tokens';
import { computeSource, DEFAULT_RANGE, pricesSource, usageSource, type ActivityRange } from './activity';
import { GuideDialog } from './GuidePages';
import { GuideIcon } from './GuideIcon';
import { GUIDE_CARDS, guideParam, homeMode, readSeen, writeSeen, type GuideCard, type GuideId } from './guides';
import { barShowsMoney, Overview } from './Overview';

/** How often the Activity charts' usage is read again while Home is open and visible. */
const USAGE_RELOAD_MS = 60_000;

const GuideTile = ({ card, onPick }: { card: GuideCard; onPick: (id: GuideId) => void }) => (
  <Box
    component="button"
    type="button"
    onClick={() => onPick(card.id)}
    sx={{
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      textAlign: 'left',
      font: 'inherit',
      cursor: 'pointer',
      padding: '18px 20px',
      borderRadius: '12px',
      border: `1px solid ${color.border}`,
      backgroundColor: color.surface,
      color: color.text,
      '&:hover': { borderColor: color.primary },
    }}
  >
    <Stack direction="row" spacing={1.5} alignItems="center">
      <GuideIcon id={card.id} />
      <Typography sx={text.title}>{card.title}</Typography>
    </Stack>
    <Typography sx={{ ...text.body, color: color.textSecondary, flex: 1 }}>{card.description}</Typography>
    <Stack direction="row" spacing={1.25} alignItems="baseline">
      <Typography sx={{ ...text.body, color: color.primary, fontWeight: 600 }}>Open the guide</Typography>
      <Typography sx={text.caption}>{card.time}</Typography>
    </Stack>
  </Box>
);

/** The two guides, side by side: call a model, or run an agent. */
export const GetStarted = ({ onPick }: { onPick: (id: GuideId) => void }) => (
  <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
    {GUIDE_CARDS.map((c) => (
      <GuideTile key={c.id} card={c} onPick={onPick} />
    ))}
  </Box>
);

/** Get started, once Home shows the overview: the coding-agent line and the two guides. */
const GetStartedDialog = ({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (id: GuideId) => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
      <Typography component="span" sx={text.title}>
        Get started
      </Typography>
      <IconButton aria-label="Close" onClick={onClose} size="small">
        <CloseIcon fontSize="small" />
      </IconButton>
    </DialogTitle>
    <DialogContent dividers sx={{ backgroundColor: 'background.default' }}>
      <Stack spacing={2}>
        <AgentSetupRow />
        <GetStarted onPick={onPick} />
      </Stack>
    </DialogContent>
  </Dialog>
);

/**
 * Home: where everyone lands after signing in. Before anything is used, one line
 * for a coding agent and the two guides, nothing else; after, the account's
 * overview (spend, balance, activity, what needs attention), with the guides
 * behind Get started. A guide opens over Home (`?guide=`), so closing it lands back.
 */
const HomePage = () => {
  const balance = useBalance();
  const profile = useProfile();
  const plans = usePlans();
  const statements = useStatements();
  const payments = usePayments();
  const late = useLateDeposits();
  const owner = useAccount().account ?? null;
  const compute = useCompute();
  const sandboxes = useSandboxes();
  const models = useModels();
  const manifests = useMemo(() => pricingByModel(models.cards), [models.cards]);
  const prices = usePrices();
  const unit = useMemo(() => pricesPart(prices), [prices]);
  const meter = useMeterKey();
  const month = monthOf(Date.now());
  const inference = useMonthInference(month, true, meter, manifests, unit);
  const statement = useMemo(
    () => (statements.data ?? []).find((s) => s.month === month) ?? null,
    [statements.data, month],
  );
  const [range, setRange] = useState<ActivityRange>(DEFAULT_RANGE);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) setReload((n) => n + 1);
    }, USAGE_RELOAD_MS);
    return () => window.clearInterval(t);
  }, []);

  const [seen, setSeen] = useState(() => readSeen(owner));
  useEffect(() => setSeen(readSeen(owner)), [owner]);
  const mode = homeMode({
    seen,
    sandboxes: sandboxes.data ? sandboxes.data.items.length : null,
    inferenceUnits: inference.kind === 'ready' ? inference.data.gpuUnits : null,
    chargedCents: statement?.totals.charges_usd_cents ?? null,
  });
  // The range's usage is read only for the overview: the start view shows none of it.
  const usageRead = useUsageData(mode === 'overview' ? meter.key : null, range, reload, meter.onAuthError);
  useEffect(() => {
    if (mode === 'overview' && !seen) {
      writeSeen(owner);
      setSeen(true);
    }
  }, [mode, seen, owner]);
  const [dialog, setDialog] = useState(false);
  const [params, setParams] = useSearchParams();
  const guide = guideParam(params.get('guide'));
  const openGuide = (id: GuideId | null) => {
    setDialog(false);
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('guide', id);
        else next.delete('guide');
        return next;
      },
      { replace: !id },
    );
  };

  const line = planLine(profile.data?.plan, plans.data);
  // As the account bar decides it (it shows nothing until the profile is read). A $0 it still holds back, until
  // plans and payments are read, counts as shown: the row must not flash instead of the bar.
  const moneyInBar =
    !!profile.data &&
    !profile.error &&
    barShowsMoney({
      balance: balance.data ?? null,
      runwayDays: statement?.estimate?.runway_days ?? null,
      cardStrip: cardCreditStrip(plans.trials, !!profile.data.card, trialCreditsReceived(payments.data)),
      payments: payments.data ?? null,
      late,
    });
  const signIn = meter.signIn ?? (compute.status === 'needs-signing' ? compute.retry : undefined);

  return (
    <Box>
      {/* The coding-agent line comes first, so the header introduces only the guides. */}
      {mode === 'start' && (
        <Box marginBottom={2}>
          <AgentSetupRow />
        </Box>
      )}
      <Box marginBottom="20px">
        <PageHeader
          title={mode === 'start' ? 'Get started' : 'Home'}
          subtitle={
            mode === 'start'
              ? 'Pick a guide. Each one ends with a working result.'
              : 'Your account across models and sandboxes.'
          }
          actions={
            mode === 'overview' ? (
              <Button variant="outlined" color="secondary" onClick={() => setDialog(true)}>
                Get started
              </Button>
            ) : undefined
          }
        />
      </Box>

      {mode === 'start' ? (
        <Stack spacing={2}>
          <GetStarted onPick={openGuide} />
          {signIn && (
            <Typography sx={text.caption}>
              Used Cere before?{' '}
              <Link component="button" onClick={signIn} sx={{ fontSize: 'inherit', verticalAlign: 'baseline' }}>
                Show your overview
              </Link>
            </Typography>
          )}
        </Stack>
      ) : (
        <>
          <Overview
            balance={balance.data ?? null}
            statement={statement}
            moneyInBar={moneyInBar}
            sandboxes={sandboxes.data?.items ?? null}
            sandboxRead={computeSource(compute.status, sandboxes)}
            usage={usageSource(meter, usageRead)}
            prices={pricesSource(unit)}
            range={range}
            onRange={setRange}
            signIn={signIn}
          />
          {line && (
            <Typography sx={{ ...text.secondary, marginTop: '16px' }} paddingX="22px">
              {[line.now, line.next].filter(Boolean).join(' ')}
            </Typography>
          )}
        </>
      )}

      <GetStartedDialog open={dialog} onClose={() => setDialog(false)} onPick={openGuide} />
      <GuideDialog id={guide} onClose={() => openGuide(null)} onSwitch={openGuide} />
    </Box>
  );
};

export default HomePage;
