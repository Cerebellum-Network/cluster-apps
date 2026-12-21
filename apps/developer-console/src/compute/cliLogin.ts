/**
 * The `cere login` line for this console's network. The CLI signs in to its
 * own default gateway unless told otherwise (ddc-node
 * `packages/cli/config/config.go`, DefaultAPIURL; `--api-url` in `login.go`),
 * finds that network's console from it, and saves it: every later command, and
 * the Python SDK, then call the same gateway.
 */
import { computeConfig } from './computeConfig';

/** The CLI's default gateway, by its name and by the one it had before (the default of cere 0.1.18 and earlier). */
const CLI_DEFAULT_GATEWAYS = [
  'https://api.compute.dev.ddcdragon.com',
  'https://agent-gateway.compute.dev.ddcdragon.com',
];

/** `cere login` with `flags`, naming the gateway when it isn't the one the CLI takes by default. */
export function cliLogin(flags = '', gatewayUrl: string = computeConfig.gatewayUrl): string {
  const url = gatewayUrl.replace(/\/+$/, '');
  const api = url && !CLI_DEFAULT_GATEWAYS.includes(url) ? `--api-url ${url}` : '';
  return ['cere login', flags, api].filter(Boolean).join(' ');
}
