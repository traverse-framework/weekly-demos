#!/usr/bin/env bash
# Sets up published traverse-mcp v0.17.1 in a temp dir OUTSIDE this demo tree,
# syncs the verified registry index, and caches ONLY catalog.allowlist (2 capabilities).
set -euo pipefail
cd "$(dirname "$0")/.."
MCP_HOME=${MCP_HOME:-${TMPDIR:-/tmp}/hot-swap-mcp-0.17.1}
node tools/verify.mjs --check-allowlist
mkdir -p "$MCP_HOME"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) T=x86_64-unknown-linux-gnu ;;
  Linux-aarch64) T=aarch64-unknown-linux-gnu ;;
  Darwin-arm64) T=aarch64-apple-darwin ;;
  *) echo "no prebuilt traverse-mcp for $(uname -sm)"; exit 3 ;;
esac
B=https://github.com/traverse-framework/traverse/releases/download/traverse-mcp-v0.17.1
if [ ! -x "$MCP_HOME/traverse-mcp" ]; then
  if [ -n "${TRAVERSE_MCP_BIN:-}" ] && [ -x "$TRAVERSE_MCP_BIN" ]; then
    cp "$TRAVERSE_MCP_BIN" "$MCP_HOME/traverse-mcp"
  else
    ( cd "$MCP_HOME" && curl -fsSLO "$B/traverse-mcp-$T.tar.gz" && curl -fsSLO "$B/traverse-mcp-$T.tar.gz.sha256" && (sha256sum -c "traverse-mcp-$T.tar.gz.sha256" 2>/dev/null || shasum -a 256 -c "traverse-mcp-$T.tar.gz.sha256") && tar xzf "traverse-mcp-$T.tar.gz" )
  fi
fi
rm -rf "$MCP_HOME/cache"
"$MCP_HOME/traverse-mcp" sync --out "$MCP_HOME/synced-state.json" --json > "$MCP_HOME/sync.json"
grep -v '^#' catalog.allowlist | sed '/^\s*$/d' | while read -r ref; do
  "$MCP_HOME/traverse-mcp" prepare-cache --synced-state "$MCP_HOME/synced-state.json" --cache "$MCP_HOME/cache" --ref "${ref/@/@=}" --json > /dev/null
done
node tools/verify.mjs --mcp "$MCP_HOME"
echo "$MCP_HOME"
