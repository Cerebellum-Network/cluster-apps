import { useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

import type { Operator } from '~/api/operators';
import { AddHostForm } from '~/cloud/AddHostForm';
import { OperatorSignIn, useOperatorAccess, type OperatorAccess } from '~/cloud/OperatorAccess';
import { useCloud } from '~/cloud/useCloud';
import type { ShellContext } from '~/components/Shell';
import { Loading, PageHeader, color, hairline, text } from '~/components/ui';
import { PROVIDER_HOME } from '~/session/role';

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

/** Rent a machine: renting at a cloud is the only way today, so the page is just that form. Reached from the button on My nodes. */
export function ProviderAdd() {
  const { provider } = useOutletContext<ShellContext>();
  const access = useOperatorAccess();
  const operators = provider?.operators ?? [];
  const [opId, setOpId] = useState(operators[0]?.id ?? '');
  const op = operators.find((o) => o.id === opId) ?? operators[0] ?? null;

  return (
    <>
      <Typography
        component={Link}
        to={PROVIDER_HOME}
        sx={{ ...text.secondary, display: 'inline-block', marginBottom: 1, textDecoration: 'none' }}
      >
        ← My nodes
      </Typography>
      <PageHeader
        title="Rent a machine"
        subtitle="Rent a GPU machine at a cloud; it joins as a node and shows under My nodes."
      />
      <Stack spacing={2} sx={{ maxWidth: 820 }}>
        <Box
          component="section"
          sx={{ border: hairline, borderRadius: '10px', padding: '14px 16px', backgroundColor: color.surface }}
        >
          {!op ? (
            <Typography sx={text.secondary}>Renting needs an operator admitted by the cluster team.</Typography>
          ) : (
            <>
              {operators.length > 1 && (
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={op.id}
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
              {access.signedIn(op) ? (
                <RentAt key={op.id} op={op} access={access} />
              ) : (
                <OperatorSignIn op={op} access={access} />
              )}
            </>
          )}
        </Box>
      </Stack>
    </>
  );
}
