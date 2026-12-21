import { Box, Button, Stack, Typography } from '@cluster-apps/ui';
import { Link, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { NavLink } from 'react-router-dom';

import UsageChart, { PLOT_HEIGHT, type ChartSeries } from '~/applications/Inference/pages/usage/UsageChart';
import { usd } from '~/billing/format';
import { compactWords, stepPhrase } from '~/inference/usageMath';
import { color, CONTROL_HEIGHT, text } from '~/theme/tokens';
import {
  ACTIVITY_RANGES,
  countWords,
  deltaText,
  deltaTone,
  RANGE_LABEL,
  RANGE_PREVIOUS,
  type ActivityChart,
  type ActivityRange,
  type Delta,
  type NotReady,
  type Polarity,
} from './activity';

const TONE = { good: color.success, bad: color.danger, neutral: color.textSecondary } as const;

/** "$0", "$0.015", "$1.5", "$120", "$12k": money on an axis, short but never two ticks alike. */
export const moneyTick = (v: number): string =>
  v === 0 ? '$0' : Math.abs(v) >= 1000 ? `$${compactWords(v)}` : `$${Number(v.toPrecision(2))}`;

/** The change against the previous period, coloured by what a rise means. */
const DeltaLabel = ({ d, upIs }: { d: Delta; upIs: Polarity }) => (
  <Box
    component="span"
    sx={{ fontSize: 12, fontWeight: 600, color: TONE[deltaTone(d, upIs)] }}
    aria-label={`Change: ${deltaText(d)}`}
  >
    {deltaText(d)}
  </Box>
);

/** In place of the plot: still reading, waiting on the wallet, or why there is nothing. */
const StateBody = ({ state, signIn }: { state: NotReady; signIn?: () => void }) =>
  state.kind === 'loading' ? (
    <Typography sx={{ ...text.title, color: color.textTertiary }} aria-label="Loading">
      …
    </Typography>
  ) : (
    <Box>
      <Typography sx={{ ...text.value, color: color.textTertiary }}>No data</Typography>
      {state.kind === 'signin' ? (
        signIn ? (
          <Typography sx={text.caption}>
            <Link component="button" onClick={signIn} sx={{ fontSize: 'inherit', verticalAlign: 'baseline' }}>
              Continue
            </Link>{' '}
            to read it with your wallet.
          </Typography>
        ) : (
          <Typography sx={text.caption}>Waiting for your wallet.</Typography>
        )
      ) : (
        <Typography sx={text.caption}>{state.why}</Typography>
      )}
    </Box>
  );

const LINK_WORD: Record<ActivityChart['id'], string> = { spend: 'Billing', requests: 'Usage', sandboxes: 'All' };

/** One of Home's charts: the Usage chart drawn as lines, with figures, changes and honest notes. */
export const ActivityChartCard = ({
  chart,
  signIn,
  height = PLOT_HEIGHT,
  narrow,
}: {
  chart: ActivityChart;
  signIn?: () => void;
  height?: number;
  /** Half the width: fewer date labels. */
  narrow?: boolean;
}) => {
  const format = chart.money ? usd : countWords;
  const series: ChartSeries[] = chart.state
    ? []
    : chart.lines.map((l) => ({
        key: l.key,
        label: l.label,
        color: l.color,
        data: l.data,
        total: l.total,
        value: l.value,
        note: l.delta && <DeltaLabel d={l.delta} upIs={l.upIs} />,
      }));
  const empty = !chart.state && chart.lines.every((l) => l.total === 0 && l.data.every((v) => v === 0));
  // With nothing drawn the body says why; the labels would only repeat it.
  const extra = (chart.state ? [] : chart.labels).map((l) => (
    <Stack key={l.key} component="li" direction="row" alignItems="center" gap="6px" sx={{ fontSize: 13 }}>
      <Box component="span" sx={{ color: 'text.secondary' }}>
        {l.label}
      </Box>
      <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {l.value ?? (l.why?.kind === 'loading' ? '…' : 'No data')}
      </Box>
      {l.delta && <DeltaLabel d={l.delta} upIs={l.upIs} />}
    </Stack>
  ));
  const sub = `Per ${stepPhrase(chart.stepMs)}${chart.money ? ', estimate' : ''}`;
  return (
    // The card fills its grid cell, so cards side by side are the same height.
    <Box
      sx={{ minWidth: 0, '& > *': { height: '100%', boxSizing: 'border-box' } }}
      role="group"
      aria-label={chart.title}
    >
      <UsageChart
        kind="line"
        title={chart.title}
        sub={sub}
        startsMs={chart.endsMs}
        barMs={chart.stepMs}
        series={series}
        format={format}
        tickFormat={chart.money ? moneyTick : compactWords}
        allowDecimals={chart.money}
        yWidth={chart.money ? 52 : 44}
        height={height}
        maxDateLabels={narrow ? 4 : 8}
        body={
          chart.state ? (
            <StateBody state={chart.state} signIn={signIn} />
          ) : empty ? (
            'Nothing in this period.'
          ) : undefined
        }
        extra={extra}
        foot={
          chart.notes.length > 0 && (
            <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: '8px' }}>
              {chart.notes.join(' ')}
            </Typography>
          )
        }
        actions={
          <Stack direction="row" alignItems="center" gap="12px">
            {chart.headline && (
              <Typography sx={{ ...text.value, fontVariantNumeric: 'tabular-nums' }} aria-label="Total">
                {chart.headline}
              </Typography>
            )}
            <Button component={NavLink} to={chart.to} size="small" variant="text" color="secondary">
              {LINK_WORD[chart.id]}
            </Button>
          </Stack>
        }
      />
    </Box>
  );
};

/** The one time-range switch for every chart on Home. */
const RangeSwitch = ({ value, onChange }: { value: ActivityRange; onChange: (r: ActivityRange) => void }) => (
  <ToggleButtonGroup
    size="small"
    exclusive
    value={value}
    onChange={(_, v: ActivityRange | null) => v && onChange(v)}
    aria-label="Time range"
    sx={{ height: CONTROL_HEIGHT, backgroundColor: color.surface }}
  >
    {ACTIVITY_RANGES.map((r) => (
      <ToggleButton
        key={r}
        value={r}
        aria-label={RANGE_LABEL[r]}
        sx={{
          paddingX: '12px',
          textTransform: 'none',
          fontSize: 13,
          fontWeight: 600,
          color: color.textSecondary,
          borderColor: color.border,
          '&.Mui-selected, &.Mui-selected:hover': { color: color.primaryDark, backgroundColor: color.primaryTint },
        }}
      >
        {RANGE_LABEL[r].replace(/^Last /, '')}
      </ToggleButton>
    ))}
  </ToggleButtonGroup>
);

/** "Activity": the range switch, Spend across the width, then model requests and sandboxes side by side. */
export const Activity = ({
  range,
  onRange,
  charts,
  signIn,
}: {
  range: ActivityRange;
  onRange: (r: ActivityRange) => void;
  charts: { spend: ActivityChart; requests: ActivityChart; sandboxes: ActivityChart };
  signIn?: () => void;
}) => (
  <Stack spacing="12px" component="section" aria-label="Activity" sx={{ minWidth: 0 }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap gap="8px">
      <Box>
        <Typography component="h2" sx={text.title}>
          Activity
        </Typography>
        <Typography sx={text.caption}>{`${RANGE_LABEL[range]}, against the ${RANGE_PREVIOUS[range]}`}</Typography>
      </Box>
      <RangeSwitch value={range} onChange={onRange} />
    </Stack>
    <ActivityChartCard chart={charts.spend} signIn={signIn} height={200} />
    <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
      <ActivityChartCard chart={charts.requests} signIn={signIn} height={160} narrow />
      <ActivityChartCard chart={charts.sandboxes} signIn={signIn} height={160} narrow />
    </Box>
  </Stack>
);
