import type { ReactNode } from 'react';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Section } from '~/components';
import { compactWords, type StackSeries } from '~/inference/usageMath';
import { color, text } from '~/theme/tokens';

const HOUR = 3_600_000;

/**
 * The time axis for bars keyed by their end time. Up to a day and a half the
 * ticks are clock times; longer windows tick once per local day (the first bar
 * of each day) and label it with the date, at most ~8 labels, so a 7-day chart
 * reads as days, not as a run of anonymous hours.
 */
export function timeAxis(
  startsMs: number[],
  barMs: number,
  maxLabels = 8,
): {
  tick: (t: number) => string;
  full: (t: number) => string;
  /** Explicit tick positions, or undefined to let the chart choose. */
  ticks?: number[];
} {
  const full = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const multiDay = startsMs.length * barMs > 36 * HOUR;
  if (!multiDay) {
    const clock = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
    return { tick: (t) => clock.format(t), full: (t) => full.format(t) };
  }
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  const dayOf = (t: number) => new Date(t).toDateString();
  const firsts = startsMs.filter((t, i) => i > 0 && dayOf(t) !== dayOf(startsMs[i - 1]));
  const every = Math.max(1, Math.ceil(firsts.length / maxLabels));
  const ticks = firsts.filter((_, i) => i % every === 0);
  return { tick: (t) => date.format(t), full: (t) => full.format(t), ticks: ticks.length >= 2 ? ticks : undefined };
}

/** Axis tick text: 12px tertiary, the same on every chart. */
export const TICK = { fontSize: 12, fill: color.textTertiary };

export const PLOT_HEIGHT = 220;

/**
 * Even ticks from 0 to a round top just above `max`, about `count` steps of
 * 1, 2, 2.5 or 5 × 10^k: "0 / 1 / 2 / 3 / 4", "0 / 500 / 1,000 / 1,500".
 * `integer` keeps whole steps (counts of things).
 */
export function niceTicks(max: number, count = 4, integer = false): number[] {
  if (!(max > 0) || !Number.isFinite(max)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10]
    .map((m) => m * mag)
    .filter((s) => !integer || (s >= 1 && Number.isInteger(s)))
    .concat(integer ? [Math.max(1, Math.ceil(raw))] : [])
    .find((s) => s >= raw)!;
  const steps = Math.max(1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** One series the chart draws: a stack segment, or a line. */
export type ChartSeries = Pick<StackSeries, 'key' | 'label' | 'color' | 'data' | 'total'> & {
  /** Beside the legend's figure: a change against the previous period. */
  note?: ReactNode;
  /** The legend's figure, when it isn't `format(total)` ("12+"). */
  value?: string;
};

/**
 * The console's time chart: a card with a title, a sub line, the plot, and a
 * legend that carries each series' total over the period. Stacked bars by
 * default (Inference → Usage, by model); `kind="line"` draws one line per
 * series on the same axes, grid, tooltip and legend (Home).
 */
const UsageChart = ({
  title,
  sub,
  startsMs,
  barMs,
  series,
  format,
  kind = 'bar',
  actions,
  body,
  extra,
  foot,
  tickFormat = compactWords,
  allowDecimals = true,
  yWidth = 44,
  height = PLOT_HEIGHT,
  maxDateLabels = 8,
}: {
  title: string;
  /** "per hour, by model". */
  sub: string;
  startsMs: number[];
  barMs: number;
  series: ChartSeries[];
  format: (v: number) => string;
  kind?: 'bar' | 'line';
  /** On the card's title row, right-aligned (a headline total). */
  actions?: ReactNode;
  /** Drawn instead of the plot, at its height: loading, why there is no data, nothing in the period. */
  body?: ReactNode;
  /** More legend entries after the series' (figures that aren't drawn). */
  extra?: ReactNode;
  /** Under the legend: a caption that qualifies the figures. */
  foot?: ReactNode;
  tickFormat?: (v: number) => string;
  /** False for counts of whole things: no 0.5 tick. */
  allowDecimals?: boolean;
  yWidth?: number;
  height?: number;
  /** Date labels along a multi-day axis, at most: fewer on a narrow card. */
  maxDateLabels?: number;
}) => {
  const rows = startsMs.map((t, i) => ({ t, ...Object.fromEntries(series.map((s) => [s.key, s.data[i] ?? 0])) }));
  const time = timeAxis(startsMs, barMs, maxDateLabels);
  // Lines get round ticks on a round top; bars keep the chart's own (Usage is unchanged).
  const yTicks =
    kind === 'line' ? niceTicks(Math.max(0, ...series.flatMap((s) => s.data)), 4, !allowDecimals) : undefined;
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke={color.grid} />
      <XAxis
        dataKey="t"
        tickFormatter={time.tick}
        ticks={time.ticks}
        interval={time.ticks ? 0 : 'preserveEnd'}
        minTickGap={24}
        tick={TICK}
        tickLine={false}
        stroke={color.border}
        {...(kind === 'line' && { padding: { left: 10, right: 10 } })}
      />
      <YAxis
        width={yWidth}
        tickFormatter={tickFormat}
        allowDecimals={allowDecimals}
        {...(yTicks && { ticks: yTicks, domain: [0, yTicks[yTicks.length - 1]], interval: 0 })}
        tick={TICK}
        tickLine={false}
        axisLine={false}
      />
      <Tooltip
        labelFormatter={(t: number) => time.full(t)}
        formatter={(v) => (typeof v === 'number' ? format(v) : '—')}
        contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: color.border }}
        {...(kind === 'line' && { cursor: { stroke: color.border, strokeWidth: 1 }, itemStyle: { color: color.text } })}
      />
    </>
  );
  const margin = { top: 4, right: 4, bottom: 0, left: 0 };
  const placeholder = body ?? (series.length === 0 ? 'Nothing in this period.' : null);
  // No total in the header unless the caller puts one there: on Usage the tile above shows it.
  return (
    <Section title={title} actions={actions}>
      <Typography sx={{ ...text.caption, marginTop: '-8px', marginBottom: '12px' }}>{sub}</Typography>
      {placeholder ? (
        <Box sx={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
          {typeof placeholder === 'string' ? <Typography sx={text.secondary}>{placeholder}</Typography> : placeholder}
        </Box>
      ) : (
        <Box role="img" aria-label={`${title} ${sub}`} sx={{ width: '100%', height }}>
          <ResponsiveContainer width="100%" height="100%">
            {kind === 'line' ? (
              <LineChart data={rows} margin={margin}>
                {axes}
                {series.map((s) => (
                  <Line
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    type="monotone"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    dot={false}
                    activeDot={{ r: 4, fill: s.color, stroke: color.surface, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            ) : (
              <BarChart data={rows} margin={margin} barCategoryGap={rows.length > 60 ? 0 : '12%'}>
                {axes}
                {series.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId="usage"
                    fill={s.color}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </Box>
      )}
      <Stack
        component="ul"
        direction="row"
        flexWrap="wrap"
        useFlexGap
        gap="8px 18px"
        sx={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}
      >
        {series.map((s) => (
          <Stack key={s.key} component="li" direction="row" alignItems="center" gap="6px" sx={{ fontSize: 13 }}>
            <Box
              aria-hidden
              sx={
                kind === 'line'
                  ? { width: 12, height: 2, borderRadius: '1px', backgroundColor: s.color, flexShrink: 0 }
                  : { width: 10, height: 10, borderRadius: '2px', backgroundColor: s.color, flexShrink: 0 }
              }
            />
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {s.label}
            </Box>
            <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {s.value ?? format(s.total)}
            </Box>
            {s.note}
          </Stack>
        ))}
        {extra}
      </Stack>
      {foot}
    </Section>
  );
};

export default UsageChart;
