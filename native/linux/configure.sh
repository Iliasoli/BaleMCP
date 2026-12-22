#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -u) != 0 ]] || exit 1
conf="$HOME/.balemcp-native"
mkdir -p "$conf"; chmod 700 "$conf"
read -r -p 'Official Linux tunnel runtime absolute path: ' runtime
[[ "$runtime" == /* && -x "$runtime" ]] || { echo 'Runtime must be an executable absolute path.' >&2; exit 1; }
read -r -p 'Tunnel ID (tunnel_...): ' id
[[ "$id" =~ ^tunnel_[a-zA-Z0-9_-]+$ ]] || exit 1
read -r -s -p 'Restricted runtime API key (hidden): ' key; echo
[[ -n "$key" && "$key" != *[[:space:]]* ]] || exit 1
printf '%s\n' "$runtime" > "$conf/runtime-path"
printf '%s\n' "$id" > "$conf/tunnel-id"
printf '%s\n' "$key" > "$conf/runtime-key"
chmod 600 "$conf/runtime-path" "$conf/tunnel-id" "$conf/runtime-key"
unset key
echo 'Tunnel configuration saved locally.'
