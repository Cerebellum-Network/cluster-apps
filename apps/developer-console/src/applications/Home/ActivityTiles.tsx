import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Link, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { NavLink } from 'react-router-dom';

import { usd } from '~/billing/format';
import { color, CONTROL_HEIGHT, text } from '~/theme/tokens';
import {
  ACTIVITY_RANGES,
  barTime,
  countWords,
  deltaText,
  deltaTone,
  RANGE_LABEL,
  RANGE_PREVIOUS,
  type ActivityRange,
  type ActivityTile,
  type TileChart,
} from './activity';

const TONE = { good: color.success, bad: color.danger, neutral: color.textSecondary } as const;

/** One series, no axes: the shape of the period, with the bar's figure on hover. */
const Spark = ({ chart, height }: { chart: TileChart; height: number }) => {
  const rows = chart.values.map((v, i) => ({ t: chart.barStartsMs[i], v }));
  const format = (v: number) => (chart.money ? usd(v) : countWords(v));
  const tooltip = (
    <Tooltip
      cursor={{ fill: color.grid, stroke: color.border }}
      labelFormatter={(t: number) => barTime(t, chart.stepMs)}
      formatter={(v) => [typeof v === 'number' ? format(v) : '–', chart.money ? 'Spend' : 'Count']}
      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: color.border }}
    />
  );
  const margin = { top: 2, right: 0, bottom: 0, left: 0 };
  return (
    <Box sx={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        {chart.kind === 'line' ? (
          <AreaChart data={rows} margin={margin}>
            <XAxis dataKey="t" hide />
            {tooltip}
            <Area
              type="monotone"
              dataKey="v"
              stroke={color.primary}
              strokeWidth={1.5}
              fill={color.primaryTint}
              isAnimationActive={false}
              dot={false}
            />
          </AreaChart>
        ) : (
          <BarChart data={rows} margin={margin} barCategoryGap="16%">
            <XAxis dataKey="t" hide />
            {tooltip}
            <Bar dataKey="v" fill={color.primary} radius={[2, 2, 0, 0]} minPointSize={1} isAnimationActive={false} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </Box>
  );
};

/**
 * A metric tile: label, big value, change against the previous period, and a
 * small chart. A tile with nothing to show keeps its place and says No data.
 */
export const Tile = ({ tile, wide, signIn }: { tile: ActivityTile; wide?: boolean; signIn?: () => void }) => {
  const { body } = tile;
  const chartHeight = wide ? 64 : 40;
  const muted = { ...text.title, color: color.textTertiary };
  return (
    <Box
      role="group"
      aria-label={tile.label}
      sx={{
        border: `1px solid ${color.border}`,
        borderRadius: '16px',
        backgroundColor: color.surface,
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        minWidth: 0,
        minHeight: wide ? 168 : 140,
        boxSizing: 'border-box',
      }}
    >
      <Typography
        component={NavLink}
        to={tile.to}
        sx={{ ...text.label, textDecoration: 'none', '&:hover': { color: color.primary } }}
      >
        {tile.label}
      </Typography>
      {body.kind === 'ready' ? (
        <>
          <Typography
            sx={{ ...(wide ? text.amount : text.title), fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}
          >
            {body.value}
          </Typography>
          <Stack direction="row" spacing={0.75} alignItems="baseline" flexWrap="wrap" useFlexGap>
            {body.delta && (
              <Typography
                sx={{ fontSize: 12, fontWeight: 600, color: TONE[deltaTone(body.delta, body.upIs)] }}
                aria-label={`Change: ${deltaText(body.delta)}`}
              >
                {deltaText(body.delta)}
              </Typography>
            )}
            <Typography sx={text.caption}>{body.note}</Typography>
          </Stack>
          <Box sx={{ marginTop: 'auto', paddingTop: '8px' }}>
            {body.chart && (
              <>
                <Spark chart={body.chart} height={chartHeight} />
                {body.chart.caption && (
                  <Typography sx={{ ...text.caption, color: color.textTertiary, marginTop: '2px' }}>
                    {body.chart.caption}
                  </Typography>
                )}
              </>
            )}
          </Box>
        </>
      ) : body.kind === 'loading' ? (
        <Typography sx={muted} aria-label="Loading">
          …
        </Typography>
      ) : (
        <>
          <Typography sx={muted}>No data</Typography>
          {body.kind === 'signin' ? (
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
            <Typography sx={text.caption}>{body.why}</Typography>
          )}
        </>
      )}
    </Box>
  );
};

/** The one time-range switch for the whole Activity section. */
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

/** "Activity": the range switch, two wide tiles, then a row of small ones. */
export const Activity = ({
  range,
  onRange,
  tiles,
  signIn,
}: {
  range: ActivityRange;
  onRange: (r: ActivityRange) => void;
  tiles: { wide: ActivityTile[]; small: ActivityTile[] };
  signIn?: () => void;
}) => (
  <Stack spacing="12px" component="section" aria-label="Activity">
    <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap gap="8px">
      <Box>
        <Typography component="h2" sx={text.title}>
          Activity
        </Typography>
        <Typography sx={text.caption}>{`${RANGE_LABEL[range]}, against the ${RANGE_PREVIOUS[range]}`}</Typography>
      </Box>
      <RangeSwitch value={range} onChange={onRange} />
    </Stack>
    <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
      {tiles.wide.map((t) => (
        <Tile key={t.id} tile={t} wide signIn={signIn} />
      ))}
    </Box>
    <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
      {tiles.small.map((t) => (
        <Tile key={t.id} tile={t} signIn={signIn} />
      ))}
    </Box>
  </Stack>
);
