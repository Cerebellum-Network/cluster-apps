/**
 * The S3 endpoint developers point their S3 clients at: the cluster's `https://s3.<domain>`, path-style
 * (src/cluster/clusterDomain.ts). The console's own S3 calls go to the configured gateway,
 * `storageConfig.ddcS3GatewayUrl`, which a deployment may still set to an older host; this is what it shows.
 *
 * Kept out of storageConfig.ts, which other apps compile without this console's cluster config.
 */
import { clusterConfig } from '~/cluster/clusterConfig';
import { shownServiceUrl } from '~/cluster/clusterDomain';
import { storageConfig } from './storageConfig';

export const s3Endpoint = (): string => shownServiceUrl(clusterConfig.domain, 's3', storageConfig.ddcS3GatewayUrl);
