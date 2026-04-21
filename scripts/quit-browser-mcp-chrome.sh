#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE_DIR="$ROOT/.chrome-mcp/profile"

pids="$(
  ps -Ao pid,args |
    awk -v profile="$PROFILE_DIR" '$0 ~ "Google Chrome" && index($0, "--user-data-dir=" profile) { print $1 }'
)"

if [[ -z "$pids" ]]; then
  echo "No dedicated Browser MCP Chrome instance is running."
  exit 0
fi

kill -TERM $pids
echo "Quit dedicated Browser MCP Chrome instance: $pids"
