import { Box } from '@cluster-apps/ui';

import { DDC_CLUSTER_NAME } from '~/constants';
import { CONTROL_HEIGHT, color } from '~/theme/tokens';

export type ClusterChipProps = {
  /** The cluster's name; the deployment's `clusterName` by default. */
  name?: string;
  /** Below 1200px wide, only the name (the header, where the controls need the room). */
  compact?: boolean;
};

/**
 * "Connected to Dragon 2 (TESTNET)": the cluster this console serves, as its
 * deployment names it (`clusterName` in /config.js), in a green pill the height
 * of the header's controls. Nothing when the deployment names no cluster.
 */
const ClusterChip = ({ name = DDC_CLUSTER_NAME, compact }: ClusterChipProps) =>
  name ? (
    <Box
      component="span"
      title={`Connected to ${name}`}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        boxSizing: 'border-box',
        height: CONTROL_HEIGHT,
        padding: '0 12px',
        borderRadius: '16px',
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color: color.success,
        backgroundColor: color.successTint,
      }}
    >
      <Box component="span" sx={compact ? { display: { xs: 'none', lg: 'inline' } } : undefined}>
        Connected to&nbsp;
      </Box>
      {name}
    </Box>
  ) : null;

export default ClusterChip;
