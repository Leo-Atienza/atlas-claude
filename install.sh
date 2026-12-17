#!/bin/bash
# Same as `node install.mjs`; options are passed through (--dry-run, --vault).
set -euo pipefail
command -v node >/dev/null || { echo "ATLAS needs Node 18 or newer: https://nodejs.org"; exit 1; }
exec node "$(dirname "$0")/install.mjs" "$@"
