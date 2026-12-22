#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) != 0 ]] || { echo 'Run as the dedicated non-root user.' >&2; exit 1; }
cd "$(dirname "$0")/.."
command -v node >/dev/null
command -v npm >/dev/null
command -v git >/dev/null
npm install --ignore-scripts --no-audit --no-fund
npm run setup
npm test
