#!/usr/bin/env bash
set -euo pipefail
if tmux has-session -t '=balemcp-native' 2>/dev/null; then
 tmux send-keys -t '=balemcp-native' C-c
else
 echo 'Native session is not running.'
fi
