#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -u) != 0 ]] || exit 1
app="$(cd "$(dirname "$0")/.." && pwd)"
conf="$HOME/.balemcp-native"
[[ -s "$conf/state.json" && -s "$conf/runtime-path" && -s "$conf/runtime-key" && -s "$conf/tunnel-id" ]] || { echo 'Enroll and configure first.' >&2; exit 1; }
[[ "$app" != *[[:space:]]* ]] || { echo 'Move the repository to a path without spaces.' >&2; exit 1; }
runtime="$(<"$conf/runtime-path")"
[[ -x "$runtime" ]] || exit 1
export CONTROL_PLANE_API_KEY="$(<"$conf/runtime-key")"
export CONTROL_PLANE_TUNNEL_ID="$(<"$conf/tunnel-id")"
export MCP_COMMAND="$app/linux/stdio.sh"
export HEALTH_LISTEN_ADDR=127.0.0.1:18080
cd "$app"
exec 9>"$conf/tunnel.lock"
flock -n 9 || { echo 'Another native tunnel is running.' >&2; exit 1; }
child=''
stop(){ trap - INT TERM HUP; if [[ -n "$child" ]]; then kill -TERM "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true; fi; exit 0; }
trap stop INT TERM HUP
while :; do
 "$runtime" run & child=$!
 rc=0; wait "$child" || rc=$?; child=''
 printf '[balemcp-native] Runtime exited (%s). Restarting in 15 seconds.\n' "$rc" >&2
 sleep 15 & child=$!; wait "$child" || true; child=''
done
