#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) != 0 ]] || exit 1
app="$(cd "$(dirname "$0")/.." && pwd)"
[[ "$app" != *[[:space:]]* ]] || exit 1
[[ -s "$HOME/.balemcp-native/state.json" && -s "$HOME/.balemcp-native/runtime-key" ]] || { echo 'Enroll and configure first.' >&2; exit 1; }
if tmux has-session -t '=balemcp-native' 2>/dev/null; then echo 'Already running.'; exit 0; fi
tmux new-session -d -s balemcp-native -c "$app" "$app/linux/run.sh"
echo 'Started. Inspect: tmux attach -t =balemcp-native'
