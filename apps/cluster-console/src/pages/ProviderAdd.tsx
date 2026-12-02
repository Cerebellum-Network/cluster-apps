import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { Operator } from '~/api/operators';
import { AddHostForm } from '~/cloud/AddHostForm';
import { OperatorSignIn, useOperatorAccess, type OperatorAccess } from '~/cloud/OperatorAccess';
import { useCloud } from '~/cloud/useCloud';
import type { ShellContext } from '~/components/Shell';
import { Loading, PageHeader, Pill, color, hairline, text } from '~/components/ui';
import { PROVIDER_HOME } from '~/session/role';

function Choice({
  title,
  children,
  selected,
  later,
}: {
  title: string;
  children: string;
  selected?: boolean;
  later?: boolean;
}) {
  return (
    <Box
      role="radio"
      aria-checked={!!selected}
      aria-disabled={later || undefined}
      sx={{
        display: 'flex',
        gap: 1.25,
        padding: '10px 12px',
        borderRadius: '9px',
        border: selected ? `2px solid ${color.primary}` : hairline,
        backgroundColor: selected ? color.primaryTint : color.surface,
        opacity: later ? 0.6 : 1,
        cursor: later ? 'not-allowed' : 'default',
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 14,
          height: 14,
          marginTop: '3px',
          flexShrink: 0,
          borderRadius: '50%',
          boxSizing: 'border-box',
          border: selected ? `4px solid ${color.primary}` : `1.5px solid ${color.textTertiary}`,
        }}
      />
      <Box>
        <Stack direction="row" alignItems="center" gap={1}>
          <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>{title}</Typography>
          {later && <Pill>Later</Pill>}
        </Stack>
        <Typography sx={text.caption}>{children}</Typography>
      </Box>
    </Box>
  );
}

/** The form for one signed-in operator: its cloud config, then the Add host form. */
function RentAt({ op, access }: { op: Operator; access: OperatorAccess }) {
  const navigate = useNavigate();
  const cloud = useCloud(access.apiFor(op), () => access.signOut(op));
  if (!cloud.ready) return <Loading />;
  if (!cloud.config) return <Typography sx={text.secondary}>{op.name} has no cloud hosts to rent.</Typography>;
  return (
    <AddHostForm
      // A new operator is a new form: its offers, its default machine.
      key={op.id}
      api={cloud.api}
      config={cloud.config}
      onCancel={() => navigate(PROVIDER_HOME)}
      onStarted={() => navigate(PROVIDER_HOME)}
    />
  );
}

/** Add a machine: how, then the form. Renting at a cloud is the way today; installing on your own server is later. */
export function ProviderAdd() {
  const { provider } = useOutletContext<ShellContext>();
  const access = useOperatorAccess();
  const operators = provider?.operators ?? [];
  const [opId, setOpId] = useState(operators[0]?.id ?? '');
  const op = operators.find((o) => o.id === opId) ?? operators[0] ?? null;

  return (
    <>
      <PageHeader
        title="Add a machine"
        subtitle="Rent a GPU machine at a cloud; it joins as a node and shows under My nodes."
      />
      <Stack spacing={2} sx={{ maxWidth: 820 }}>
        <Box
          component="section"
          sx={{ border: hairline, borderRadius: '10px', padding: '14px 16px', backgroundColor: color.surface }}
        >
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 600, marginBottom: 1 }}>
            How will you add it?
          </Typography>
          <Box
            role="radiogroup"
            aria-label="How to add the machine"
            sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
          >
            <Choice title="Rent at a cloud" selected>
              {operators.length > 0
                ? 'Start a GPU machine at one of your operators.'
                : 'Needs an operator admitted by the cluster team.'}
            </Choice>
            <Choice title="Install on your server" later>
              Run the node on a machine you own.
            </Choice>
          </Box>
        </Box>

        <Box
          component="section"
          sx={{ border: hairline, borderRadius: '10px', padding: '14px 16px', backgroundColor: color.surface }}
        >
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 600, marginBottom: 1 }}>
            Rent at a cloud
          </Typography>
          {operators.length > 1 && (
            <ToggleButtonGroup
              size="small"
              exclusive
              value={op?.id ?? ''}
              onChange={(_, v: string | null) => v && setOpId(v)}
              aria-label="Operator"
              sx={{ marginBottom: 2 }}
            >
              {operators.map((o) => (
                <ToggleButton key={o.id} value={o.id}>
                  {o.name}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          )}
          {!op ? (
            <Typography sx={text.secondary}>
              Renting at a cloud needs an operator admitted by the cluster team. This provider has none yet.
            </Typography>
          ) : access.signedIn(op) ? (
            <RentAt key={op.id} op={op} access={access} />
          ) : (
            <OperatorSignIn op={op} access={access} />
          )}
        </Box>
      </Stack>
    </>
  );
}
