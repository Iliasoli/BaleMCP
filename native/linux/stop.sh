#!/usr/bin/env bash
set -euo pipefail
session=balemcp-native
if ! tmux has-session -t "=$session" 2>/dev/null; then
 echo 'Native session is not running.'; exit 0
fi
# Resolve the exact session to a pane ID, then address that pane directly.
pane=$(tmux list-panes -t "=$session:" -F '#{pane_id}' | head -n 1)
[[ "$pane" =~ ^%[0-9]+$ ]] || { echo 'Cannot resolve native pane.' >&2; exit 1; }
tmux send-keys -t "$pane" C-c
