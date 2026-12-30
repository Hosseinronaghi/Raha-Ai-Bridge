#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"; then
  echo 'Install Node.js 24 or newer from https://nodejs.org/en/download'
  exit 1
fi
if [ ! -f node_modules/saxes/package.json ]; then npm ci --ignore-scripts --omit=dev --no-audit --no-fund; fi
exec node app.mjs "$@"
