#!/bin/sh
# Extra origins for the Content-Security-Policy, from the environment, so one
# image serves every cluster: operators are admitted per cluster and each runs
# at its own origin the browser calls directly.
#   CSP_CONNECT_EXTRA  extra connect-src sources, space separated
#                      (e.g. "https://inference-operator-verda.compute.dev.ddcdragon.com")
#   CSP_FRAME_EXTRA    extra frame-src sources (the wallet origin when it is not under *.ddcdragon.com)
# csp.conf reads them as $csp_connect_extra / $csp_frame_extra. A csp.conf the
# chart mounts over the baked one must use those variables (or list the origins itself).
set -eu

clean() {
  # Keep only characters that can appear in a CSP source list; nothing that could end the header value.
  printf '%s' "${1:-}" | tr -c 'A-Za-z0-9:/.*_ -' ' ' | tr -s ' ' | sed 's/^ //; s/ $//'
}

connect=$(clean "${CSP_CONNECT_EXTRA:-}")
frame=$(clean "${CSP_FRAME_EXTRA:-}")

cat > /etc/nginx/conf.d/00-csp-extra.conf <<CONF
map \$host \$csp_connect_extra { default "$connect"; }
map \$host \$csp_frame_extra { default "$frame"; }
CONF
echo "csp-extra: connect-src extra: '${connect}', frame-src extra: '${frame}'"
