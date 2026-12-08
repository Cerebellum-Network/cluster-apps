import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Box, Stack, Typography } from '@cluster-apps/ui';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

import { OperatorSignIn, useOperatorAccess } from '~/cloud/OperatorAccess';
import { VolumesPanel } from '~/cloud/VolumesPanel';
import type { ShellContext } from '~/components/Shell';
import { color, hairline, PageHeader, text } from '~/components/ui';

/** Weights volumes: what keeps models on disk between machines, per operator. */
export function ProviderVolumes() {
  const { provider } = useOutletContext<ShellContext>();
  const access = useOperatorAccess();
  const operators = provider?.operators ?? [];
  const [opId, setOpId] = useState(operators[0]?.id ?? '');
  const op = operators.find((o) => o.id === opId) ?? operators[0] ?? null;

  return (
    <>
      <PageHeader
        title="Weights volumes"
        subtitle="The disks that hold your models, so a new machine starts warm instead of downloading them."
      />
      <Stack spacing={2} sx={{ maxWidth: 980 }}>
        <Box
          component="section"
          sx={{ border: hairline, borderRadius: '10px', padding: '14px 16px', backgroundColor: color.surface }}
        >
          {!op ? (
            <Typography sx={text.secondary}>Volumes need an operator admitted by the cluster team.</Typography>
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
                <VolumesPanel key={op.id} api={access.apiFor(op)} onUnauthorized={() => access.signOut(op)} />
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
