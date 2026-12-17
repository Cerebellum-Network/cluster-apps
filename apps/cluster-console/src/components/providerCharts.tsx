import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Tooltip } from '@mui/material';

import { color, text } from '~/components/ui';
import type { Bar } from '~/pages/nodeHealthModel';
import { cereText, possibleHours } from '~/pages/providerModel';

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** CERE paid per UTC day: one bar a day, a label under the first, middle and last. */
export function DayBars({ bars }: { bars: { day: string; planck: string }[] }) {
  const values = bars.map((b) => Number(BigInt(b.planck)));
  const max = Math.max(...values, 0);
  const paid = values.filter((v) => v > 0);
  const summary =
    paid.length === 0
      ? `Nothing paid in the last ${bars.length} days`
      : `Paid on ${paid.length} of the last ${bars.length} days, between ${cereText(String(Math.min(...paid)))} and ${cereText(String(max))} CERE a day`;
  const labelled = new Set([0, Math.floor((bars.length - 1) / 2), bars.length - 1]);
  return (
    <Box role="img" aria-label={summary}>
      <Stack direction="row" alignItems="flex-end" spacing={0.75} sx={{ height: 150 }}>
        {bars.map((b, i) => (
          <Tooltip key={b.day} title={`${dayLabel(b.day)}: ${cereText(b.planck)} CERE`}>
            <Box sx={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end' }}>
              <Box
                sx={{
                  width: '100%',
                  height: max > 0 && values[i] > 0 ? `${Math.max(3, Math.round((values[i] / max) * 100))}%` : '2px',
                  borderRadius: '4px 4px 0 0',
                  backgroundColor: values[i] > 0 ? color.primary : color.grid,
                }}
              />
            </Box>
          </Tooltip>
        ))}
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ marginTop: '6px' }}>
        {bars.map((b, i) => (
          <Typography key={b.day} sx={{ ...text.caption, flex: 1, textAlign: 'center', whiteSpace: 'nowrap' }}>
            {labelled.has(i) ? dayLabel(b.day) : ''}
          </Typography>
        ))}
      </Stack>
    </Box>
  );
}

/**
 * The hours a machine reported in, one cell per UTC day: in full, in part, or
 * not at all, measured against the hours it could have (from `since`, its
 * first kept hour, up to now). A day before that is an outline only.
 */
export function ReportStrip({
  days,
  since,
  now,
}: {
  days: { day: string; hours: number }[] | undefined;
  since: string;
  now: number;
}) {
  if (!days?.length) return <Typography sx={text.caption}>—</Typography>;
  const cells = days.map((d) => ({ ...d, possible: possibleHours(d.day, since, now) }));
  const counted = cells.filter((c) => c.possible > 0);
  const full = counted.filter((c) => c.hours >= c.possible).length;
  return (
    <Stack
      direction="row"
      spacing="2px"
      role="img"
      aria-label={`Reported in every hour on ${full} of the ${counted.length} days it was connected, of the last ${days.length}`}
    >
      {cells.map((c) => (
        <Tooltip
          key={c.day}
          title={
            c.possible === 0
              ? `${dayLabel(c.day)}: no record`
              : `${dayLabel(c.day)}: reported in ${c.hours} of ${c.possible} hours`
          }
        >
          <Box
            sx={{
              width: 5,
              height: 16,
              borderRadius: '1.5px',
              boxSizing: 'border-box',
              border: c.possible === 0 ? `1px solid ${color.grid}` : 'none',
              backgroundColor:
                c.possible === 0
                  ? 'transparent'
                  : c.hours >= c.possible
                    ? color.success
                    : c.hours > 0
                      ? color.warningSoft
                      : color.danger,
            }}
          />
        </Tooltip>
      ))}
    </Stack>
  );
}

const hourLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * One measure of a machine over the last 24 hours, a bar per clock hour on a
 * scale from 0 to `max`. An hour with no report is a gap with a faint base,
 * not a zero.
 */
export function HourBars({ label, bars, max, scale }: { label: string; bars: Bar[]; max: number; scale: string }) {
  const known = bars.filter((b) => b.value !== null).length;
  return (
    <Box role="img" aria-label={`${label}, last 24 hours: reported in ${known} of them`}>
      <Stack direction="row" justifyContent="space-between" sx={{ marginBottom: '4px' }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{label}</Typography>
        <Typography sx={text.caption}>{scale}</Typography>
      </Stack>
      <Stack
        direction="row"
        alignItems="flex-end"
        spacing="2px"
        sx={{ height: 44, borderBottom: `1px solid ${color.grid}` }}
      >
        {bars.map((b) => (
          <Tooltip key={b.hour} title={`${hourLabel(b.hour)}: ${b.text}`}>
            <Box sx={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end' }}>
              {b.value !== null && (
                <Box
                  sx={{
                    width: '100%',
                    height: max > 0 ? `${Math.min(100, (b.value / max) * 100)}%` : 0,
                    minHeight: '2px',
                    borderRadius: '2px 2px 0 0',
                    backgroundColor: color.primary,
                  }}
                />
              )}
            </Box>
          </Tooltip>
        ))}
      </Stack>
      <Stack direction="row" justifyContent="space-between" sx={{ marginTop: '4px' }}>
        <Typography sx={text.caption}>{hourLabel(bars[0].hour)}</Typography>
        <Typography sx={text.caption}>Now</Typography>
      </Stack>
    </Box>
  );
}
