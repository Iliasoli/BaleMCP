#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -u) != 0 ]] || { echo 'Run as the enrolled user.' >&2; exit 1; }
conf="$HOME/.balemcp-native"
for f in runtime-path runtime-key tunnel-id http-token; do
 [[ -f "$conf/$f" && ! -L "$conf/$f" && -s "$conf/$f" ]] || { echo "Missing or unsafe $f" >&2; exit 1; }
done
runtime="$(<"$conf/runtime-path")"
[[ -x "$runtime" ]] || { echo 'Runtime unavailable.' >&2; exit 1; }
[[ "$conf" != *[[:space:],]* ]] || { echo 'Unsupported state path.' >&2; exit 1; }
exec 9>"$conf/tunnel.lock"
flock -n 9 || { echo 'Stop existing Bale tunnel first.' >&2; exit 1; }
token="$(<"$conf/http-token")"
[[ "$token" =~ ^[a-f0-9]{64}$ ]] || { echo 'Invalid HTTP token.' >&2; exit 1; }
header="$(mktemp "$conf/http-header.XXXXXXXX")"
trap 'rm -f -- "$header"' EXIT
printf 'Bearer %s' "$token" > "$header"
unset token
unset MCP_COMMAND MCP_SERVER_URL MCP_EXTRA_HEADERS MCP_DISCOVERY_EXTRA_HEADERS
export CONTROL_PLANE_API_KEY="$(<"$conf/runtime-key")"
export CONTROL_PLANE_TUNNEL_ID="$(<"$conf/tunnel-id")"
export MCP_SERVER_URL="http://127.0.0.1:18082/mcp"
export MCP_EXTRA_HEADERS="Authorization: file:$header"
export MCP_DISCOVERY_EXTRA_HEADERS="Authorization: file:$header"
export HEALTH_LISTEN_ADDR=127.0.0.1:18080
# Check the actual HTTP service before starting the private tunnel.
app="$(cd "$(dirname "$0")/.." && pwd)"
node "$app/http-smoke.mjs" >/dev/null
child=''
stop(){ trap - INT TERM HUP; if [[ -n "$child" ]]; then kill -TERM "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true; fi; exit 0; }
trap stop INT TERM HUP
"$runtime" run & child=$!
rc=0
wait "$child" || rc=$?
exit "$rc"
