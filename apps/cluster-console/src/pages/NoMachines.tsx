import { Box, Typography } from '@cluster-apps/ui';

import { CopyKey } from '~/cloud/OperatorAccess';
import { color, hairline, text } from '~/components/ui';

/**
 * A provider with no operators (a new wallet is its own provider): nothing to
 * list, so say so, and give the wallet's key, which is what a provider team's
 * owner needs to add it as a proxy.
 */
export function NoMachines({ account }: { account: string }) {
  return (
    <Box
      component="section"
      aria-label="No machines yet"
      sx={{
        maxWidth: 820,
        border: hairline,
        borderRadius: '10px',
        padding: '18px 20px',
        backgroundColor: color.surface,
      }}
    >
      <Typography component="h2" sx={{ fontSize: 15, fontWeight: 700 }}>
        No machines yet
      </Typography>
      <Typography sx={{ ...text.secondary, marginTop: 1.5 }}>Your key</Typography>
      <Box sx={{ marginTop: 0.75 }}>
        <CopyKey publicKey={account} />
      </Box>
      <Typography sx={{ ...text.secondary, marginTop: 1.5 }}>
        To run machines for a provider team, send it to the team&apos;s owner.
      </Typography>
    </Box>
  );
}
