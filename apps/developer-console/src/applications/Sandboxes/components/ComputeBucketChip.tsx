import { Box, MenuItem, TextField } from '@cluster-apps/ui';

import { useCompute } from '~/compute/ComputeProvider';
import { mono } from '~/theme/tokens';
import { BucketChip } from './ui';

/**
 * The compute pages' bucket: a picker when the wallet owns more than one bucket (the pick is remembered for the
 * account in this browser), else the plain chip.
 */
export const ComputeBucketChip = () => {
  const { bucketId, buckets, selectBucket } = useCompute();
  if (!bucketId || buckets.length < 2) return <BucketChip bucketId={bucketId} />;
  return (
    <TextField
      select
      size="small"
      label="Compute bucket"
      value={bucketId}
      onChange={(e) => selectBucket(e.target.value)}
      title="The bucket your access token is for: sandboxes, secrets and usage on these pages belong to it, and usage is metered to it."
      sx={{ minWidth: 150, '& .MuiInputBase-input': { fontSize: 13, fontWeight: 600, py: '4px' } }}
      inputProps={{ 'aria-label': 'Compute bucket' }}
    >
      {buckets.map((b) => (
        <MenuItem key={b} value={b}>
          <Box component="span" sx={{ fontFamily: mono, fontSize: 13 }}>
            {b}
          </Box>
        </MenuItem>
      ))}
    </TextField>
  );
};

export default ComputeBucketChip;
