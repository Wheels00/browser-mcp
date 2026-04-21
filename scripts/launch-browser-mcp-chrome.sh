#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE_DIR="$ROOT/.chrome-mcp/profile"
EXTERNAL_DIR="$PROFILE_DIR/External Extensions"

mkdir -p "$EXTERNAL_DIR"

cat > "$EXTERNAL_DIR/bjfgambnhccakkhmkepdoekmckoijdlc.json" <<'JSON'
{
  "external_update_url": "https://clients2.google.com/service/update2/crx"
}
JSON

cat > "$EXTERNAL_DIR/nngceckbapebfimnlniiiahkandclblb.json" <<'JSON'
{
  "external_update_url": "https://clients2.google.com/service/update2/crx"
}
JSON

if ! ps -Ao args | grep -F -- "--user-data-dir=$PROFILE_DIR" | grep -F "Google Chrome" >/dev/null; then
  open -n -a "Google Chrome" --args \
    "--user-data-dir=$PROFILE_DIR" \
    --profile-directory=Default \
    --no-first-run \
    --no-default-browser-check \
    --disable-features=ChromeWhatsNewUI \
    --remote-debugging-port=9223 \
    about:blank
fi

node "$ROOT/scripts/connect-browser-mcp-tab.mjs"
