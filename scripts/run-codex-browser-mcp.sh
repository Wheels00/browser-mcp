#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT/.chrome-mcp"
LOG_FILE="${BROWSER_MCP_LOG_FILE:-$LOG_DIR/codex-mcp.log}"

mkdir -p "$LOG_DIR"

log() {
  printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >>"$LOG_FILE"
}

cd "$ROOT" || exit 1
export BROWSER_MCP_ROOT="$ROOT"

log "starting browser-mcp pid=$$ node=$(command -v node) root=$ROOT"
node "$ROOT/dist/index.js"
status=$?
log "exited browser-mcp pid=$$ status=$status"
exit "$status"
