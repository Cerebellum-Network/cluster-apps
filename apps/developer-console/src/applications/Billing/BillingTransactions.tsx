import { Box, Button, Stack, Typography, Table, TableHead, TableBody, TableRow, TableCell } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useEffect, useState } from 'react';

import { useAccount } from '~/hooks';
import { Pill, Section } from '~/components';
import { color, text } from '~/theme/tokens';
import { normalizeAccount, type TransactionType } from '~/billing/api';
import { transactionRow, transactionsToCsv } from '~/billing/model';
import { usePaymentApi, useTransactions } from '~/billing/useBilling';

type Filter = 'all' | TransactionType;

const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: 'all', label: 'All', empty: 'No transactions yet.' },
  { value: 'topup', label: 'Top-ups', empty: 'No top-ups yet.' },
  { value: 'charge', label: 'Charges', empty: 'No charges yet.' },
];

/**
 * Transactions (mockup board dv_13_bill): top-ups, plan fees and credits, and charges in one list,
 * newest first, from payment-service's /transactions, a page (50) at a time.
 * A charge is what the chain took from the balance in one balance reading, so
 * the charges add up to the months' Charged. Times are UTC, as the months are.
 */
export function BillingTransactions({
  reloadSignal = 0,
  nameOf,
}: {
  reloadSignal?: number;
  /** A plan's name by its id, for a plan fee's row. */
  nameOf?: (id: string) => string;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const { page, index, hasNext, hasPrevious, next, previous } = useTransactions(filter === 'all' ? null : filter);
  // The page bumps this while it waits for a top-up to land, so the row shows up as soon as it is listed.
  const reloadPage = page.reload;
  useEffect(() => {
    if (reloadSignal > 0) reloadPage();
  }, [reloadSignal, reloadPage]);
  const api = usePaymentApi();
  const account = useAccount();
  const pubkey = account.account ? normalizeAccount(account.account) : null;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const rows = (page.data?.transactions ?? []).map((t, i) => transactionRow(t, i, nameOf));
  const first = index * 50;
  const empty = FILTERS.find((f) => f.value === filter)!.empty;

  const downloadCsv = async () => {
    if (!pubkey) return;
    setExporting(true);
    setExportError(null);
    try {
      const all = await api.allTransactions(pubkey, filter === 'all' ? undefined : filter);
      const url = URL.createObjectURL(new Blob([transactionsToCsv(all)], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filter === 'all' ? 'transactions.csv' : `transactions-${filter}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Couldn’t export the transactions.');
    } finally {
      setExporting(false);
    }
  };

  let body;
  if (page.error)
    body = (
      <Typography sx={{ ...text.secondary, padding: '16px 22px' }} color="error">
        Couldn’t read your transactions. {page.error}
      </Typography>
    );
  else if (page.data === null && page.settled)
    // The service doesn't serve /transactions here yet (404 on the route).
    body = <Typography sx={{ ...text.secondary, padding: '16px 22px' }}>Transactions aren’t available yet.</Typography>;
  else if (!page.data) body = <Typography sx={{ ...text.secondary, padding: '16px 22px' }}>Loading…</Typography>;
  else if (rows.length === 0) body = <Typography sx={{ ...text.secondary, padding: '16px 22px' }}>{empty}</Typography>;
  else
    body = (
      <>
        <Table
          size="small"
          sx={{
            opacity: page.loading ? 0.6 : 1,
            '& .MuiTableCell-root': { borderColor: color.border },
            '& .MuiTableCell-root:first-of-type': { paddingLeft: '22px' },
            '& .MuiTableCell-root:last-of-type': { paddingRight: '22px' },
          }}
        >
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...text.caption, width: 140 }}>Date, UTC</TableCell>
              <TableCell sx={{ ...text.caption, width: 100 }}>Type</TableCell>
              <TableCell sx={{ ...text.caption, width: 120 }} align="right">
                Amount
              </TableCell>
              <TableCell sx={text.caption}>Details</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.when}</TableCell>
                <TableCell>
                  <Pill tone={r.tone}>{r.label}</Pill>
                </TableCell>
                <TableCell
                  align="right"
                  sx={{
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                    color: r.credit ? color.success : color.text,
                  }}
                >
                  {r.amount}
                </TableCell>
                <TableCell sx={{ color: color.textSecondary }}>{r.details}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ padding: '10px 22px 12px' }}>
          <Typography sx={{ ...text.caption, flex: 1 }}>
            {/* The service pages by cursor and sends no total: "of N" only once the last page is in. */}
            {first + 1}–{first + rows.length}
            {!page.data.next_cursor ? ` of ${first + rows.length}` : ''}
          </Typography>
          <Button variant="text" size="small" disabled={!hasPrevious || page.loading} onClick={previous}>
            Previous
          </Button>
          <Button variant="text" size="small" disabled={!hasNext} onClick={next}>
            Next
          </Button>
        </Stack>
      </>
    );

  return (
    <Section flush>
      <Stack direction="row" alignItems="center" gap="16px" flexWrap="wrap" sx={{ padding: '18px 22px 14px' }}>
        <Typography component="h2" sx={text.title}>
          Transactions
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_, v: Filter | null) => v && setFilter(v)}
          aria-label="Show"
          sx={{ backgroundColor: color.surface }}
        >
          {FILTERS.map((f) => (
            <ToggleButton
              key={f.value}
              value={f.value}
              sx={{
                paddingX: '12px',
                textTransform: 'none',
                fontSize: 13,
                fontWeight: 600,
                color: color.textSecondary,
                borderColor: color.border,
                '&.Mui-selected, &.Mui-selected:hover': {
                  color: color.primaryDark,
                  backgroundColor: color.primaryTint,
                },
              }}
            >
              {f.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography sx={{ ...text.caption, flex: 1, minWidth: 200 }}>
          A charge is what was taken from your balance for one period of use.
        </Typography>
        <Box>
          <Button variant="text" size="small" disabled={!pubkey || exporting || !rows.length} onClick={downloadCsv}>
            {exporting ? 'Preparing…' : 'Download CSV'}
          </Button>
        </Box>
      </Stack>
      {exportError && (
        <Typography sx={{ ...text.caption, padding: '0 22px 8px' }} color="error">
          Couldn’t export: {exportError}
        </Typography>
      )}
      {body}
    </Section>
  );
}
