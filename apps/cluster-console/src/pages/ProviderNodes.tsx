import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { Button } from '@mui/material';

import type { ConsoleApi } from '~/api/client';
import type { FleetView } from '~/api/metricsTypes';
import type { Operator } from '~/api/operators';
import type { NodesView } from '~/api/types';
import { HostActions, HostDetail, HostNoticeToast, StatusCell, RateChip } from '~/cloud/HostCells';
import { hostErrorLines, providerName } from '~/cloud/hosts';
import { OperatorSignIn, useOperatorAccess } from '~/cloud/OperatorAccess';
import { useCloud, type Cloud } from '~/cloud/useCloud';
import type { ShellContext } from '~/components/Shell';
import { color, Loading, PageHeader, Panel, RowsTable } from '~/components/ui';
import { useView } from '~/hooks/useView';
import { useDownRows } from '~/pages/DownRows';
import { NodeDetail, GpuUse, Instances, Quiet, nodeColumns } from '~/pages/NodesTable';
import { NoMachines } from '~/pages/NoMachines';
import { ConnectButton, MyMachinesPanel, useMyMachines } from '~/pages/MyMachines';
import { nodeRows, type NodeRow } from '~/pages/inferenceNodes';
import { hostGroup, providerRows, type ProviderRow } from '~/pages/providerRows';
import { GROUP } from '~/pages/nodeOrder';
import { hasNoMachines, isManager } from '~/session/role';
import { useSession } from '~/session/SessionProvider';

const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  border: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

/** Reads one signed-in operator's hosts and hands the page its cloud; draws nothing. */
function CloudSource({
  op,
  api,
  onCloud,
  onUnauthorized,
}: {
  op: Operator;
  api: ConsoleApi;
  onCloud: (id: string, c: Cloud) => void;
  onUnauthorized: (op: Operator) => void;
}) {
  const cloud = useCloud(api, () => onUnauthorized(op));
  useEffect(() => onCloud(op.id, cloud), [op.id, cloud, onCloud]);
  return null;
}

/** Whether a signed-in operator's first reads are done: its config, then its hosts when it has cloud hosts. */
const settled = (c: Cloud | undefined) => !!c && c.ready && (!c.config || c.hostsLoaded);

interface TableProps {
  operators: Operator[];
  clouds: Record<string, Cloud>;
  /** The cluster's view of the nodes: null for a wallet that cannot read it (not a manager) or before it is read. */
  nodes: NodeRow[] | null;
  /** The cluster's view is still being read. */
  nodesLoading: boolean;
  onNodesChanged: () => void;
  onCount: (n: number) => void;
}

/** My nodes: one table, the Inference nodes table's columns, a row per host of every operator. */
function NodesTable({ operators, clouds, nodes, nodesLoading, onCount }: TableProps) {
  const navigate = useNavigate();
  const loading = nodesLoading || operators.some((o) => !settled(clouds[o.id]));
  const hosts = useMemo(
    () =>
      operators.flatMap((o) =>
        (clouds[o.id]?.hosts ?? []).map((host) => ({
          operator: o.id,
          host,
          removing: clouds[o.id]?.removing[host.id] ?? null,
        })),
      ),
    [operators, clouds],
  );
  const rows = useMemo(() => providerRows(hosts, nodes), [hosts, nodes]);
  useEffect(() => {
    if (!loading) onCount(rows.length);
  }, [loading, rows.length, onCount]);
  const openNode = new URLSearchParams(useLocation().search).get('node');
  const down = useDownRows(
    rows,
    (r) => hostGroup(r) === GROUP.down,
    (r) => r.key,
    openNode,
  );

  const lines = operators.flatMap((o) => hostErrorLines(clouds[o.id]?.hostErrors, clouds[o.id]?.config?.providers));

  if (loading) return <Loading />;
  return (
    <Panel flush>
      {lines.map((line) => (
        <Typography key={line} role="status" sx={{ fontSize: 12.5, color: color.warning, padding: '8px 22px 0' }}>
          {line}
        </Typography>
      ))}
      <RowsTable
        rows={down.rows}
        rowKey={(r) => r.key}
        rowHeight={64}
        tight
        empty="No rented hosts yet. Use Rent a host to rent one."
        columns={[
          ...nodeColumns<ProviderRow>({
            node: (r) => r.node,
            nodeExtra: (r) => <RateChip h={r.host} />,
            // The provider is chosen in the sidebar: the column names the cloud only.
            provider: (r) => (
              <Typography sx={{ fontSize: 13 }}>
                {providerName(clouds[r.operator]?.config?.providers, r.host.provider)}
              </Typography>
            ),
            status: (r) =>
              clouds[r.operator] ? <StatusCell h={r.host} cloud={clouds[r.operator]} removing={!!r.removing} /> : null,
            instances: (r, open) =>
              r.joined ? (
                <Instances r={r.node} open={open} readOnly />
              ) : (
                <Quiet>{r.host.node_id ? 'Not reported' : 'No model'}</Quiet>
              ),
            gpuUse: (r) => (r.joined ? <GpuUse r={r.node} /> : <>—</>),
          }),
          {
            label: (
              <Box component="span" sx={VISUALLY_HIDDEN}>
                Actions
              </Box>
            ),
            width: 124,
            render: (r) =>
              clouds[r.operator] && !r.removing ? (
                <HostActions host={r.host} cloud={clouds[r.operator]} onChanged={clouds[r.operator].refresh} />
              ) : null,
          },
        ]}
        detail={(r) => (
          <Stack spacing={1.5}>
            <HostDetail h={r.host} />
            {r.joined && <NodeDetail r={r.node} readOnly />}
          </Stack>
        )}
      />
      {down.toggle}
      {operators.map(
        (o) =>
          clouds[o.id] && (
            <HostNoticeToast key={o.id} cloud={clouds[o.id]} onAddHost={() => navigate('/provider/add')} />
          ),
      )}
    </Panel>
  );
}

/** A manager also reads the cluster's nodes, so a joined host shows its models and GPU use. */
function WithClusterNodes(props: Omit<TableProps, 'nodes' | 'nodesLoading' | 'onNodesChanged'>) {
  const nv = useView<NodesView>('/nodes', undefined, 30_000);
  const fv = useView<FleetView>('/fleet', undefined, 60_000);
  const nodes = useMemo(
    () => (nv.data || fv.data ? nodeRows(nv.data?.items ?? [], fv.data?.inference ?? []) : null),
    [nv.data, fv.data],
  );
  const reading = !nv.data && !fv.data && (nv.loading || fv.loading);
  return (
    <NodesTable
      {...props}
      nodes={nodes}
      nodesLoading={reading}
      onNodesChanged={() => {
        nv.refresh();
        fv.refresh();
      }}
    />
  );
}

/** My nodes: the provider's machines, one row per host at every operator it uses. */
export function ProviderNodes() {
  const { info, api } = useSession();
  const mine = useMyMachines(api);
  const hasConnected = (mine.data?.invites.length ?? 0) > 0;
  const { setNodeCount, provider } = useOutletContext<ShellContext>();
  const access = useOperatorAccess();
  const operators = useMemo(() => provider?.operators ?? [], [provider]);
  const signedIn = operators.filter((o) => access.signedIn(o));
  const [clouds, setClouds] = useState<Record<string, Cloud>>({});
  const onCloud = useMemo(
    () => (id: string, c: Cloud) => setClouds((prev) => (prev[id] === c ? prev : { ...prev, [id]: c })),
    [],
  );
  const noOperators = hasNoMachines(provider);

  const props = {
    operators: signedIn,
    clouds,
    onCount: setNodeCount,
  };

  return (
    <>
      <PageHeader
        title="My nodes"
        subtitle={
          noOperators && hasConnected
            ? 'The nodes you run in this cluster.'
            : `The nodes you run${provider && !provider.self ? ` for ${provider.name}` : ''}: your machines, and every host at each operator that provider uses.`
        }
        actions={
          <>
            <ConnectButton data={mine.data} />
            {!noOperators && (
              <Button
                component={Link}
                to="/provider/add"
                size="small"
                variant={hasConnected ? 'outlined' : 'contained'}
              >
                Rent a host
              </Button>
            )}
          </>
        }
      />
      {mine.loaded && <MyMachinesPanel data={mine.data} error={mine.error} onLeave={mine.leave} />}
      {noOperators && mine.loaded && !hasConnected && <NoMachines account={provider?.account || info?.account || ''} />}
      {signedIn.map((o) => (
        <CloudSource
          key={o.id}
          op={o}
          api={access.apiFor(o)}
          onCloud={onCloud}
          onUnauthorized={(op) => access.signOut(op)}
        />
      ))}
      <Stack spacing={2}>
        {operators
          .filter((o) => !access.signedIn(o))
          .map((o) => (
            <Panel key={o.id} title={o.name}>
              <OperatorSignIn op={o} access={access} />
            </Panel>
          ))}
        {signedIn.length > 0 &&
          (isManager(info) ? (
            <WithClusterNodes {...props} />
          ) : (
            <NodesTable {...props} nodes={null} nodesLoading={false} onNodesChanged={() => undefined} />
          ))}
      </Stack>
    </>
  );
}
