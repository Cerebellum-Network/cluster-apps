import { Box, Table, TableBody, TableCell, TableHead, TableRow } from '@cluster-apps/ui';

import { Pill, Section } from '~/components';
import { byFee, type Plan } from '~/billing/plans';
import { compareRows } from '~/billing/welcome';
import { color } from '~/theme/tokens';

/**
 * Under the plan cards: what each plan sets, side by side (fee, included use,
 * model requests at once, sandbox size, storage, delivery), from the same plan
 * fields the cards show. Only the catalogue's plans; a Custom plan's limits are
 * agreed one to one.
 */
export function PlanCompare({ plans, current }: { plans: Plan[]; current: string | null }) {
  const sorted = byFee(plans);
  const rows = compareRows(sorted);
  if (sorted.length < 2) return null;
  const head = { backgroundColor: color.inset, fontWeight: 600, whiteSpace: 'nowrap' } as const;
  return (
    <Section title="Compare plans" flush>
      <Box sx={{ overflowX: 'auto', borderTop: `1px solid ${color.border}` }}>
        <Table size="small" aria-label="Compare plans">
          <TableHead>
            <TableRow>
              <TableCell sx={head} />
              {sorted.map((p) => (
                <TableCell key={p.id} sx={head}>
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    {p.name}
                    {p.id === current && <Pill tone="primary">Current plan</Pill>}
                  </Box>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.label}>
                <TableCell component="th" scope="row" sx={{ color: color.textSecondary, whiteSpace: 'nowrap' }}>
                  {r.label}
                </TableCell>
                {r.values.map((v, i) => (
                  <TableCell key={sorted[i].id} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {v}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Section>
  );
}
