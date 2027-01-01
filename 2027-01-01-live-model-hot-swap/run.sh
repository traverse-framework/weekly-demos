#!/usr/bin/env bash
# Single command: ./run.sh
# Runs the signed model hot-swap on every available host, writes docs/report.html,
# captures screenshots and leaves the live dashboard on http://127.0.0.1:8785.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$HOME/.deno/bin:$HOME/.dotnet:$PATH"
PORT=${PORT:-8785}
BASE="http://127.0.0.1:$PORT"
say() { printf '\n== %s\n' "$*"; }

[ -d node_modules/traverse-embedder-web ] || npm ci --no-audit --no-fund
if [ ! -f bundle/runtime/runtime.wasm ] || [ ! -f published/v1/model.wasm ] || [ ! -f published/v2/model.wasm ]; then
  bash fetch.sh
fi

if [ "${OFFLINE:-}" = "1" ]; then
  say "Catalog: using shipped minimal catalog (OFFLINE=1)"
else
  say "Catalog: rebuilding from the live registry and catalog.allowlist"
  CATALOG_TOOL="${CATALOG_TOOL:-tools/minimal-catalog.mjs}"
  node "$CATALOG_TOOL" --allowlist catalog.allowlist --out published/catalog.json
fi
node hosts/make-bundle.mjs >/dev/null
node tools/verify.mjs

# Do not let proofs from an earlier run stand in for a host that is skipped now.
rm -f proof/node.json proof/deno.json proof/chromium.json proof/native.json proof/dotnet.json proof/mcp.json proof/compare.json

status=$(curl -fsS "$BASE/api/status" 2>/dev/null || true)
if [ -n "$status" ]; then
  node -e 'const s=JSON.parse(process.argv[1]); if(s.demo!=="live-model-hot-swap-2027-01-01"||s.root!==process.cwd()){console.error("Port is used by another server; choose PORT=<free port>");process.exit(1)}' "$status"
elif curl -s -o /dev/null --max-time 1 "$BASE/" ; then
  echo "Port $PORT is used by another server; choose PORT=<free port>"; exit 1
else
  if command -v setsid >/dev/null 2>&1; then
    PORT=$PORT setsid nohup node server.mjs >"/tmp/hot-swap-server-$PORT.log" 2>&1 </dev/null &
  else
    PORT=$PORT nohup node server.mjs >"/tmp/hot-swap-server-$PORT.log" 2>&1 </dev/null &
  fi
  for i in $(seq 1 30); do curl -fsS "$BASE/api/status" >/dev/null 2>&1 && break; sleep 0.2; done
  curl -fsS "$BASE/api/status" >/dev/null
fi

say "Node (traverse-embedder-web@0.17.1)"
node hosts/node-run.mjs

if command -v deno >/dev/null 2>&1 && [ -z "${SKIP_DENO:-}" ]; then
  say "Deno (traverse-embedder-web@0.17.1)"
  BASE=$BASE deno run -A --node-modules-dir=manual --location "$BASE/" hosts/deno-run.mjs
else
  say "Deno: skipped"
fi

if [ -z "${SKIP_NATIVE:-}" ] && command -v cargo >/dev/null 2>&1; then
  say "Native Rust (crates.io traverse-runtime 0.17.1)"
  export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-${TMPDIR:-/tmp}/hotswap-native-target}
  (cd native && cargo build --release --locked --quiet)
  "$CARGO_TARGET_DIR/release/hot-swap-native" .
else
  say "Native Rust: skipped"
fi

if [ -z "${SKIP_DOTNET:-}" ] && command -v dotnet >/dev/null 2>&1; then
  say ".NET 8 (NuGet TraverseEmbedder 0.17.1)"
  (cd dotnet && DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 dotnet run -c Release -- ..)
else
  say ".NET 8: skipped"
fi

if [ -z "${SKIP_MCP:-}" ]; then
  say "traverse-mcp 0.17.1 (Mode A JSON-RPC stdio)"
  MCP_HOME=$(bash hosts/mcp-setup.sh | tail -1)
  MCP_HOME=$MCP_HOME node hosts/mcp-run.mjs
fi

node tools/build-report.mjs --strict

CHROME=${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)}
if [ -n "$CHROME" ] && [ -z "${SKIP_BROWSER:-}" ]; then
  say "Chromium live execution and screenshots"
  CHROME=$CHROME BASE=$BASE node hosts/screenshots.mjs
else
  say "Chromium: skipped"
fi

say "Final report"
node tools/build-report.mjs --strict
echo "Live dashboard: $BASE"
echo "Static report: docs/report.html"
