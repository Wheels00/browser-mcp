#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE_DIR="$ROOT/.chrome-mcp/profile"
EXTERNAL_DIR="$PROFILE_DIR/External Extensions"
CDP_BASE="${BROWSER_MCP_CDP_BASE:-http://127.0.0.1:9223}"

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

cdp_ready() {
  curl -fsS "$CDP_BASE/json/version" >/dev/null 2>&1
}

profile_running() {
  ps -Ao args | grep -F -- "--user-data-dir=$PROFILE_DIR" | grep -F "Google Chrome" >/dev/null
}

launch_chrome() {
  open -n -a "Google Chrome" --args \
    "--user-data-dir=$PROFILE_DIR" \
    --profile-directory=Default \
    --no-first-run \
    --no-default-browser-check \
    --disable-features=ChromeWhatsNewUI \
    --remote-debugging-port=9223 \
    about:blank
}

launched=0
if ! cdp_ready && ! profile_running; then
  launch_chrome
  launched=1
fi

for _ in {1..90}; do
  if cdp_ready; then
    break
  fi
  if [[ "$launched" == "0" ]] && ! profile_running; then
    launch_chrome
    launched=1
  fi
  sleep 0.5
done

if ! cdp_ready; then
  echo "Chrome DevTools did not become ready at $CDP_BASE for $PROFILE_DIR" >&2
  exit 1
fi

node "$ROOT/scripts/connect-browser-mcp-tab.mjs"
