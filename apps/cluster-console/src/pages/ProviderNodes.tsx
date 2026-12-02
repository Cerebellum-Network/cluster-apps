import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Box, Typography } from '@cluster-apps/ui';
import { Button } from '@mui/material';

import type { Operator } from '~/api/operators';
import { HostActions, HostCell, HostDetail, HostNoticeToast, StatusCell, isStopped } from '~/cloud/HostCells';
import { OperatorSignIn, useOperatorAccess, type OperatorAccess } from '~/cloud/OperatorAccess';
import { accountLine, hostErrorLines } from '~/cloud/hosts';
import { useCloud } from '~/cloud/useCloud';
import { Loading, PageHeader, Panel, RowsTable, text } from '~/components/ui';
import type { ShellContext } from '~/components/Shell';
import { color } from '~/components/ui';
import { NoMachines } from '~/pages/NoMachines';
import { hasNoMachines } from '~/session/role';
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

/** One operator's hosts, once the wallet is signed in to it. */
function HostsPanel({ op, access, onCount }: { op: Operator; access: OperatorAccess; onCount: (n: number) => void }) {
  const navigate = useNavigate();
  const cloud = useCloud(access.apiFor(op), () => access.signOut(op));
  const hosts = useMemo(
    () => [...cloud.hosts].sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)),
    [cloud.hosts],
  );
  useEffect(() => onCount(hosts.length), [hosts.length, onCount]);
  const balance = (cloud.config?.providers ?? [])
    .map((p) => accountLine(p, null))
    .filter((l): l is string => !!l)
    .join(' · ');

  return (
    <Panel flush title={op.name} subtitle={balance || undefined}>
      {hostErrorLines(cloud.hostErrors, cloud.config?.providers).map((line) => (
        <Typography key={line} role="status" sx={{ fontSize: 12.5, color: color.warning, padding: '8px 22px 0' }}>
          {line}
        </Typography>
      ))}
      {!cloud.ready ? (
        <Loading />
      ) : !cloud.config ? (
        <Box sx={{ padding: '4px 22px 18px' }}>
          <Typography sx={text.secondary}>{op.name} has no cloud hosts to manage.</Typography>
        </Box>
      ) : (
        <RowsTable
          rows={hosts}
          rowKey={(h) => h.id}
          rowHeight={64}
          tight
          empty="No hosts yet. Add a machine to rent one."
          columns={[
            {
              label: 'Host',
              render: (h) => (
                <Box sx={isStopped(h) ? { opacity: 0.55 } : undefined}>
                  <HostCell h={h} />
                </Box>
              ),
            },
            { label: 'Status', render: (h) => <StatusCell h={h} cloud={cloud} /> },
            {
              label: (
                <Box component="span" sx={VISUALLY_HIDDEN}>
                  Actions
                </Box>
              ),
              width: 124,
              render: (h) => <HostActions host={h} cloud={cloud} onChanged={cloud.refresh} />,
            },
          ]}
          detail={(h) => <HostDetail h={h} />}
        />
      )}
      <HostNoticeToast cloud={cloud} onChanged={cloud.refresh} onAddHost={() => navigate('/provider/add')} />
    </Panel>
  );
}

function OperatorPanel({
  op,
  access,
  onCount,
}: {
  op: Operator;
  access: OperatorAccess;
  onCount: (n: number) => void;
}) {
  if (access.signedIn(op)) return <HostsPanel op={op} access={access} onCount={onCount} />;
  return (
    <Panel title={op.name}>
      <OperatorSignIn op={op} access={access} />
    </Panel>
  );
}

/** My nodes: the provider's cloud hosts, one section per Inference Operator. */
export function ProviderNodes() {
  const { info } = useSession();
  const { setNodeCount, provider } = useOutletContext<ShellContext>();
  const access = useOperatorAccess();
  const operators = useMemo(() => provider?.operators ?? [], [provider]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const total = operators.reduce((a, op) => a + (counts[op.id] ?? 0), 0);
  useEffect(() => setNodeCount(total), [total, setNodeCount]);

  return (
    <>
      <PageHeader
        title="My nodes"
        subtitle={`The cloud hosts you run${provider && !provider.self ? ` for ${provider.name}` : ''}, at each operator that provider uses.`}
        actions={
          <Button component={Link} to="/provider/add" size="small" variant="contained">
            Add a machine
          </Button>
        }
      />
      {hasNoMachines(provider) && <NoMachines account={provider?.account || info?.account || ''} />}
      <Box sx={{ display: 'grid', gap: 2 }}>
        {operators.map((op) => (
          <OperatorPanel
            key={op.id}
            op={op}
            access={access}
            onCount={(n) => setCounts((c) => (c[op.id] === n ? c : { ...c, [op.id]: n }))}
          />
        ))}
      </Box>
    </>
  );
}
