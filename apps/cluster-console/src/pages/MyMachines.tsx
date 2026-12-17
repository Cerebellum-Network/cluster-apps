import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { Typography } from '@cluster-apps/ui';
import { Button, Tooltip } from '@mui/material';

import { ApiError, type ConsoleApi } from '~/api/client';
import { earningsApi, type NodeEarnings } from '~/api/earnings';
import { joinApi, type MyMachines as Machines } from '~/api/join';
import { ReportStrip } from '~/components/providerCharts';
import { CouldNotRead, Mono, Panel, Pill, RowsTable, Status, text } from '~/components/ui';
import { usePoll } from '~/hooks/useView';
import { ConfirmDialog } from '~/modelControl/ConfirmDialog';
import { ago } from '~/format';
import { useSession } from '~/session/SessionProvider';

import { machineRows, nextMachine, type MachineRow } from './machinesModel';
import { NodeDrawer } from './NodeDrawer';
import { earningOf, workText } from './nodeHealthModel';
import { cereText, uptime, uptimeText } from './providerModel';

/** The wallet's machines connected with an invite (T30), read every 15 s. */
export function useMyMachines(api: ConsoleApi) {
  const join = useMemo(() => joinApi(api), [api]);
  const [data, setData] = useState<Machines | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const read = useCallback(async () => {
    try {
      setData(await join.mineAll());
      setError(null);
    } catch (e) {
      // A backend without invites (no database) does not serve the route: nothing to show.
      if (e instanceof ApiError && e.isUnauthorized) window.dispatchEvent(new Event('cluster-console:session-expired'));
      else if (e instanceof ApiError && e.status === 404) setData({ invites: [], can_add: false, max: 0 });
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, [join]);
  useEffect(() => {
    void read();
    const t = setInterval(() => void read(), 15_000);
    return () => clearInterval(t);
  }, [read]);
  /** Take a machine out of the cluster, then read the machines again. */
  const leave = useCallback(
    async (id: string) => {
      await join.leave(id);
      await read();
    },
    [join, read],
  );
  return { data, error, loaded, leave };
}

/** What each of the wallet's nodes did and earned in 24 hours, read every minute; null data when this backend does not keep it (404). */
export function useNodeEarnings() {
  const { api } = useSession();
  return usePoll<NodeEarnings | null>(
    'earnings:nodes',
    api,
    (signal) =>
      earningsApi(api)
        .nodes(signal)
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.isUnauthorized)
            window.dispatchEvent(new Event('cluster-console:session-expired'));
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
    60_000,
  );
}

/** The header's button for the next machine: continue the one in progress, connect another, or the limit. */
export function ConnectButton({ data }: { data: Machines | null }) {
  const next = nextMachine(data);
  if (next.kind === 'continue')
    return (
      <Button component={RouterLink} to="/provider/connect" size="small" variant="contained">
        Continue connecting
      </Button>
    );
  if (next.kind === 'add')
    return (
      <Button component={RouterLink} to="/provider/connect?new=1" size="small" variant="contained">
        Connect a machine
      </Button>
    );
  if (next.kind === 'limit')
    return (
      <Tooltip title={`A provider may have ${next.max} machines in this cluster.`}>
        <span>
          <Button size="small" variant="contained" disabled>
            Connect a machine
          </Button>
        </span>
      </Tooltip>
    );
  return null;
}

/** The provider's machines: how each is, what it did and what it earned. A row opens the node's panel. */
export function MyMachinesPanel({
  data,
  error,
  onLeave,
}: {
  data: Machines | null;
  error: string | null;
  onLeave: (id: string) => Promise<void>;
}) {
  const { info } = useSession();
  const rows = useMemo(() => machineRows(data?.invites ?? []), [data]);
  const earnings = useNodeEarnings().data;
  const now = Date.now();
  const inviteOf = (id: string) => data?.invites.find((i) => i.id === id);
  // The open node is in the address, so it can be linked to and Back closes it.
  const [params, setParams] = useSearchParams();
  const openId = params.get('machine');
  const openRow = rows.find((r) => r.id === openId);
  const openInvite = openRow && inviteOf(openRow.id);
  const show = (id: string | null) =>
    setParams((p) => {
      if (id) p.set('machine', id);
      else p.delete('machine');
      return p;
    });
  const [leaving, setLeaving] = useState<MachineRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<{ title: string; detail?: string } | null>(null);
  const takeOut = async () => {
    if (!leaving) return;
    setBusy(true);
    setLeaveError(null);
    try {
      await onLeave(leaving.id);
      setLeaving(null);
      show(null);
    } catch (e) {
      setLeaveError({ title: 'Could not take it out', detail: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  if (error && !data) return <CouldNotRead what="your machines" error={error} />;
  if (!data || data.invites.length === 0) return null;
  return (
    <>
      <ConfirmDialog
        open={!!leaving}
        title={`Take ${leaving?.name ?? 'this machine'} out of the cluster?`}
        confirmLabel="Take it out"
        danger
        busy={busy}
        error={leaveError}
        onCancel={() => {
          setLeaving(null);
          setLeaveError(null);
        }}
        onConfirm={() => void takeOut()}
      >
        <Typography sx={{ fontSize: 14 }}>
          The cluster removes it right away and it gets no new work. Work it already did is still verified and paid.
        </Typography>
        <Typography sx={{ ...text.secondary, mt: 1.5 }}>
          The deposit the cluster put down for it goes back to the cluster after the unbonding period. To come back
          later, connect the machine again from this page.
        </Typography>
      </ConfirmDialog>
      <Panel
        title="Your machines"
        subtitle="Machines you connected with one command. Select one to see how it is doing."
        flush
      >
        <RowsTable<MachineRow>
          rows={rows}
          rowKey={(r) => r.id}
          rowHeight={56}
          empty="No machines yet."
          onOpen={(r) => show(r.id)}
          columns={[
            {
              label: 'Node',
              render: (r) => (
                <>
                  <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{r.name}</Typography>
                  <Typography sx={text.caption}>
                    <Mono>{r.host}</Mono>
                  </Typography>
                </>
              ),
            },
            {
              label: 'Hardware',
              wideOnly: true,
              render: (r) => (
                <>
                  {r.gpu !== null && <Pill tone={r.gpu ? 'primary' : 'neutral'}>{r.gpu ? 'GPU' : 'CPU only'}</Pill>}
                  <Typography sx={{ fontSize: 13, marginTop: '2px' }}>{r.hardware}</Typography>
                </>
              ),
            },
            {
              label: 'Status',
              render: (r) => (
                <>
                  <Status tone={r.status[0]}>{r.status[1]}</Status>
                  {r.connecting ? (
                    <Button
                      component={RouterLink}
                      to="/provider/connect"
                      size="small"
                      onClick={(e: { stopPropagation: () => void }) => e.stopPropagation()}
                    >
                      Continue
                    </Button>
                  ) : (
                    r.lastReport && <Typography sx={text.caption}>report {ago(r.lastReport)}</Typography>
                  )}
                </>
              ),
            },
            {
              label: 'Reported in, 30 days',
              wideOnly: true,
              render: (r) =>
                r.reported ? (
                  <ReportStrip days={r.reported.days} since={r.reported.since} now={now} />
                ) : (
                  <Typography sx={text.caption}>—</Typography>
                ),
            },
            {
              label: 'Uptime',
              align: 'right',
              render: (r) => {
                const inv = inviteOf(r.id);
                const up = inv ? uptime([inv], now) : null;
                return up ? uptimeText(up) : '—';
              },
            },
            {
              label: 'Work, 24 h',
              align: 'right',
              title: 'Data moved in and out, and requests served',
              render: (r) => {
                const n = earningOf(earnings, r.nodeKey);
                if (!n) return '—';
                const w = workText(n.used);
                return (
                  <>
                    {w.main}
                    <Typography sx={text.caption}>{w.sub}</Typography>
                  </>
                );
              },
            },
            {
              label: 'Earned, 24 h',
              align: 'right',
              render: (r) => {
                const n = earningOf(earnings, r.nodeKey);
                return n ? (
                  <>
                    <b>{cereText(n.earned)}</b> CERE
                    {n.verifying_eras > 0 && <Typography sx={text.caption}>more being verified</Typography>}
                  </>
                ) : (
                  '—'
                );
              },
            },
          ]}
        />
      </Panel>
      {openRow && openInvite && (
        <NodeDrawer
          row={openRow}
          invite={openInvite}
          earning={earningOf(earnings, openRow.nodeKey)}
          earnings={earnings}
          wallet={info?.account ?? ''}
          onClose={() => show(null)}
          onTakeOut={() => setLeaving(openRow)}
        />
      )}
    </>
  );
}
