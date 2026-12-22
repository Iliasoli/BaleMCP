#!/usr/bin/env bash
set -euo pipefail
umask 077
unset CONTROL_PLANE_API_KEY OPENAI_API_KEY
cd "$(dirname "$0")/.."
exec node server.mjs
