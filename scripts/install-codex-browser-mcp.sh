#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNNER="$ROOT/scripts/run-codex-browser-mcp.sh"

codex mcp remove browser-mcp >/dev/null 2>&1 || true
codex mcp add browser-mcp -- "$RUNNER"

codex mcp get browser-mcp
