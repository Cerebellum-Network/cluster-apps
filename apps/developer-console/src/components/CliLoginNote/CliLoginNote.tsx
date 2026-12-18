import { Box, Typography } from '@cluster-apps/ui';
import type { ReactNode } from 'react';

import { clusterConfig } from '~/cluster/clusterConfig';
import { profileSlug } from '~/cluster/clusterDomain';
import { CLI_PROFILES_VERSION, cliLoginLegacy } from '~/compute/cliLogin';
import { mono, text } from '~/theme/tokens';

const M = ({ children }: { children: ReactNode }) => (
  <Box component="span" sx={{ fontFamily: mono, fontSize: '0.92em' }}>
    {children}
  </Box>
);

/**
 * Under a `cere login --url` line: what its profile flags do, the CLI version that reads them, and the same sign-in
 * for cere 0.1.x, which takes the API's and the console's URLs. Nothing when the console knows no domain (its line is then
 * plain `cere login`).
 */
export const CliLoginNote = ({ flags = '', marginTop = '6px' }: { flags?: string; marginTop?: string }) => {
  const legacy = cliLoginLegacy(flags);
  if (!legacy) return null;
  const profile = profileSlug(clusterConfig.clusterName);
  return (
    <Typography sx={{ ...text.caption, marginTop }}>
      {profile ? (
        <>
          <M>--profile {profile}</M> keeps this cluster’s sign-in apart from other clusters’, and <M>--default</M>{' '}
        </>
      ) : (
        <>
          <M>--default</M>{' '}
        </>
      )}
      makes the commands that follow use it. It needs cere {CLI_PROFILES_VERSION} or later (<M>pip install -U cere</M>);
      with cere 0.1.x, run <M>{legacy}</M>.
    </Typography>
  );
};
