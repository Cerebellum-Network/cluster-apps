import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Alert, Button } from '@mui/material';

import type { NodeEarning, NodeEarnings, NodeHour } from '~/api/earnings';
import type { Machine, ProviderInvite } from '~/api/join';
import { HourBars } from '~/components/providerCharts';
import {
  DrawerBlock,
  Facts,
  Figure,
  Figures,
  Meter,
  Mono,
  Pill,
  RowsTable,
  SideDrawer,
  Status,
  text,
} from '~/components/ui';
import { ago, bytes, mib, plural, shortKey, shortTime } from '~/format';

import type { MachineRow } from './machinesModel';
import { disk, hourBars, kindRows, onFor, PAYOUT, perSecond, requests, share, type KindRow } from './nodeHealthModel';
import { cereText, uptime, uptimeText } from './providerModel';

/**
 * One of the provider's nodes: what it earned and from what work, how its
 * machine is doing, and its place in the cluster.
 */
export function NodeDrawer({
  row,
  invite,
  earning,
  earnings,
  wallet,
  onClose,
  onTakeOut,
}: {
  row: MachineRow;
  invite: ProviderInvite;
  /** This node's part of `earnings`; null when it has no work recorded. */
  earning: NodeEarning | null;
  /** null: this console backend does not keep them, or they are not read yet. */
  earnings: NodeEarnings | null;
  wallet: string;
  onClose: () => void;
  onTakeOut: () => void;
}) {
  const m = invite.machine;
  const now = Date.now();
  const up = uptime([invite], now);
  const problems = m?.online ? (m.report.problems ?? []) : [];
  return (
    <SideDrawer
      open
      onClose={onClose}
      title={row.name}
      subtitle={
        <>
          {row.host} · {row.hardware}
        </>
      }
    >
      <Stack spacing={2} sx={{ marginBottom: 3 }}>
        <Status tone={row.status[0]}>{row.status[1]}</Status>
        {row.status[1] === 'Offline' && m && (
          <Alert severity="error">
            <b>No report since {shortTime(m.last_report_at)}.</b> Check that the machine is on and has a network, then
            run <Mono>systemctl status ddc-provider-agent</Mono> on it.
          </Alert>
        )}
        {problems.length > 0 && (
          <Alert severity="warning">
            <b>The machine reports a problem.</b>
            {problems.map((p) => (
              <Typography key={p} sx={{ fontSize: 13, marginTop: '4px', wordBreak: 'break-word' }}>
                {p}
              </Typography>
            ))}
          </Alert>
        )}
        {row.status[1] === 'Leaving' && (
          <Alert severity="info">
            <b>Leaving the cluster.</b> It gets no new work. Work it already did is still verified and paid.
          </Alert>
        )}
        <Figures columns={2}>
          <Figure
            label="Earned, 24 hours"
            value={earning ? cereText(earning.earned) : '—'}
            unit={earning ? 'CERE' : undefined}
            sub={earning ? verifyingText(earning) : 'No work recorded in the last 24 hours'}
          />
          <Figure
            label="Uptime, 30 days"
            value={up ? uptimeText(up) : '—'}
            sub={up ? `Reported in ${up.reported} of ${up.possible} hours` : 'Counted once it is in the cluster'}
          />
        </Figures>
      </Stack>

      {m && <MachineNow m={m} now={now} />}

      {earning && (
        <>
          <DrawerBlock title="Earned by kind of work, 24 hours">
            <RowsTable<KindRow>
              rows={kindRows(earning)}
              rowKey={(r) => r.kind}
              tight
              columns={[
                { label: 'Work', render: (r) => r.kind },
                { label: 'Used', align: 'right', render: (r) => r.used },
                { label: 'Earned, CERE', align: 'right', render: (r) => cereText(r.earned) },
              ]}
            />
          </DrawerBlock>
          <DrawerBlock title="Work by hour">
            <RowsTable<NodeHour>
              rows={earning.hours}
              rowKey={(h) => h.hour}
              tight
              columns={[
                { label: 'Hour', render: (h) => shortTime(h.hour) },
                { label: 'Requests', align: 'right', render: (h) => requests(h.used).toLocaleString('en-US') },
                { label: 'Data', align: 'right', render: (h) => bytes(h.used.transferred_bytes) },
                { label: 'Earned, CERE', align: 'right', render: (h) => cereText(h.earned) },
                {
                  label: 'Payout',
                  render: (h) => <Pill tone={PAYOUT[h.payout][0]}>{PAYOUT[h.payout][1]}</Pill>,
                },
              ]}
            />
            <Typography sx={{ ...text.caption, marginTop: 1 }}>
              The cluster pays your wallet, not each node. A node’s part is what its work was worth at the cluster’s
              prices.
            </Typography>
          </DrawerBlock>
        </>
      )}
      {earnings && earnings.not_split.eras > 0 && (
        <DrawerBlock title="Paid, but not shown by node">
          <NotSplitNote n={earnings.not_split} />
        </DrawerBlock>
      )}

      <DrawerBlock title="In the cluster">
        <Facts
          items={[
            ...(invite.allowlist?.added_at
              ? ([['Joined', shortTime(invite.allowlist.added_at)]] as [string, string][])
              : []),
            ...(invite.join?.stash ? ([['Deposit', 'Covered by the cluster']] as [string, string][]) : []),
            [
              'Payouts to',
              <Mono key="w" title={wallet}>
                {shortKey(wallet)}
              </Mono>,
            ],
            ...(row.nodeKey ? ([['Node key', <Mono key="k">{row.nodeKey}</Mono>]] as [string, JSX.Element][]) : []),
          ]}
        />
      </DrawerBlock>
      {row.canLeave && (
        <Box sx={{ marginTop: 3 }}>
          <Button size="small" variant="outlined" color="secondary" onClick={onTakeOut}>
            Take out of the cluster
          </Button>
        </Box>
      )}
    </SideDrawer>
  );
}

const verifyingText = (n: NodeEarning) =>
  n.verifying_eras > 0 ? 'Its latest work is still being verified' : 'Paid to your wallet';

/** Rewards no node can be named for. */
function NotSplitNote({ n }: { n: NodeEarnings['not_split'] }) {
  return (
    <Typography sx={{ ...text.secondary }}>
      Your wallet was also paid {cereText(n.rewarded)} CERE in the last 24 hours for {plural(n.eras, 'era')}. Which node
      did that work was not recorded.
    </Typography>
  );
}

/** The machine's load as it last reported it, and over the last 24 hours. */
function MachineNow({ m, now }: { m: Machine; now: number }) {
  const l = m.report.load;
  const hw = m.report.hardware;
  const d = disk(m);
  const memory = hw?.memory_mb ?? 0;
  const peak = Math.max(0, ...(m.load_hours ?? []).map((h) => h.net_in_bytes_per_s + h.net_out_bytes_per_s));
  return (
    <>
      <DrawerBlock title={m.online ? 'The machine now' : 'The machine at its last report'}>
        {l && (
          <Stack spacing={1.5} sx={{ marginBottom: 2 }}>
            <Gauge
              label="CPU"
              value={l.cpu_percent}
              max={100}
              say={`${share(l.cpu_percent)} of ${hw?.cpus ?? '—'} cores`}
            />
            {memory > 0 && (
              <Gauge
                label="Memory"
                value={l.memory_used_mb}
                max={memory}
                say={`${mib(l.memory_used_mb)} of ${mib(memory)}`}
              />
            )}
            {d && (
              <Gauge
                label="Disk"
                value={d.usedGB}
                max={d.totalGB}
                say={`${bytes(d.usedGB * 1e9)} of ${bytes(d.totalGB * 1e9)}`}
              />
            )}
          </Stack>
        )}
        <Facts
          items={[
            ...(l
              ? ([
                  ['Node’s data', bytes(l.node_data_mb * 1_048_576)],
                  ['Network', `${perSecond(l.net_in_bytes_per_s)} in, ${perSecond(l.net_out_bytes_per_s)} out`],
                  ['Machine on for', onFor(l.uptime_s)],
                ] as [string, string][])
              : []),
            ['Last report', ago(m.last_report_at, now)],
            ['Node version', m.report.node_version || '—'],
          ]}
        />
        {!l && (
          <Typography sx={{ ...text.caption, marginTop: 1 }}>
            This machine’s agent is older and does not report its load.
          </Typography>
        )}
      </DrawerBlock>
      {(m.load_hours?.length ?? 0) > 0 && (
        <DrawerBlock title="The machine, last 24 hours">
          <Stack spacing={2}>
            <HourBars
              label="CPU"
              scale="of 100%"
              max={100}
              bars={hourBars(
                m.load_hours,
                now,
                (h) => h.cpu_percent,
                (h) => share(h.cpu_percent),
              )}
            />
            {memory > 0 && (
              <HourBars
                label="Memory"
                scale={`of ${mib(memory)}`}
                max={memory}
                bars={hourBars(
                  m.load_hours,
                  now,
                  (h) => h.memory_used_mb,
                  (h) => mib(h.memory_used_mb),
                )}
              />
            )}
            <HourBars
              label="Network, in and out"
              scale={`busiest hour ${perSecond(peak)}`}
              max={peak}
              bars={hourBars(
                m.load_hours,
                now,
                (h) => h.net_in_bytes_per_s + h.net_out_bytes_per_s,
                (h) => `${perSecond(h.net_in_bytes_per_s)} in, ${perSecond(h.net_out_bytes_per_s)} out`,
              )}
            />
          </Stack>
        </DrawerBlock>
      )}
    </>
  );
}

function Gauge({ label, value, max, say }: { label: string; value: number; max: number; say: string }) {
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" sx={{ marginBottom: '4px' }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{label}</Typography>
        <Typography sx={{ fontSize: 13 }}>{say}</Typography>
      </Stack>
      <Meter value={value} max={max} label={`${label}: ${say}`} />
    </Box>
  );
}
