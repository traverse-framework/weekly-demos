#!/usr/bin/env bash
# Single command: ./run.sh
# Runs the 4-step composed workflow across Node, Deno, Native Rust, .NET 8, and traverse-mcp,
# generates proof/compare.json and docs/report.html, and leaves the live UI on http://127.0.0.1:8784
# ready for Chromium live execution and proof capture.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$HOME/.deno/bin:$HOME/.dotnet:$PATH"
PORT=${PORT:-8784}
BASE="http://127.0.0.1:$PORT"
say() { printf '\n== %s\n' "$*"; }

[ -d node_modules/traverse-embedder-web ] || npm install --no-audit --no-fund
[ -f published/catalog.json ] && [ -f bundle/runtime/runtime.wasm ] && [ -f published/package/model.wasm ] || bash fetch.sh
node hosts/make-bundle.mjs >/dev/null

say "1/5 Node (traverse-embedder-web@0.17.1)"
node hosts/node-run.mjs

started=""
if ! curl -fsS "$BASE/api/status" >/dev/null 2>&1; then
  PORT=$PORT node server.mjs >/tmp/one-workflow-server.log 2>&1 &
  started=$!
  sleep 1
fi

if command -v deno >/dev/null 2>&1; then
  say "2/5 Deno (traverse-embedder-web@0.17.1)"
  BASE=$BASE deno run -A --node-modules-dir=manual --location "$BASE/" hosts/deno-run.mjs
else
  say "2/5 Deno: not installed, skipped"
fi

if [ -z "${SKIP_NATIVE:-}" ] && command -v cargo >/dev/null 2>&1; then
  say "3/5 Native Rust (crates.io traverse-runtime 0.17.1)"
  export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-/tmp/one-workflow-native-target}
  (cd native && cargo build --release --quiet)
  "$CARGO_TARGET_DIR/release/one-workflow-native" .
else
  say "3/5 Native Rust: skipped"
fi

if [ -z "${SKIP_DOTNET:-}" ] && command -v dotnet >/dev/null 2>&1; then
  say "4/5 .NET 8 (NuGet TraverseEmbedder 0.17.1)"
  (cd dotnet && DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 dotnet run -c Release -- ..)
else
  say "4/5 .NET 8: skipped"
fi

if [ -z "${SKIP_MCP:-}" ]; then
  say "5/5 traverse-mcp 0.17.1 (Mode A JSON-RPC stdio)"
  MCP_HOME=$(bash hosts/mcp-setup.sh | tail -1)
  MCP_HOME=$MCP_HOME node hosts/mcp-run.mjs
fi

say "Build conformance report"
node tools/build-report.mjs
echo "Live UI ready for Chromium proof at $BASE"
echo "Static report: docs/report.html | Summary: proof/compare.json"
