#!/usr/bin/env bash
# One command: ./run.sh  (or npm run demo)
# Sends 12 governance/supply-chain/contract mistakes + 2 valid controls to the exact same signed
# ONNX model package (traverse.digits-onnx@1.0.0) and catalog WASM capability (model/model.execute@1.0.0)
# across every Traverse v0.17.1 host available, grades against Spec 138, and renders the report.
# Env: PORT (8783), DENO, CHROME, CARGO, DOTNET, SKIP_NATIVE=1, SKIP_DOTNET=1, SKIP_MCP=1, KEEP_SERVER=1
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$HOME/.deno/bin:$HOME/.dotnet:$PATH"
PORT=${PORT:-8783}
BASE="http://127.0.0.1:$PORT"
say() { printf '\n== %s\n' "$*"; }

[ -d node_modules/traverse-embedder-web ] || npm install --no-audit --no-fund
[ -f published/catalog.json ] && [ -f bundle/runtime/runtime.wasm ] && [ -f published/package/model.wasm ] || bash fetch.sh
node hosts/make-bundle.mjs >/dev/null

say "Node"
node hosts/node-run.mjs

started=""
if ! curl -fsS "$BASE/api/status" >/dev/null 2>&1; then
  PORT=$PORT node server.mjs >/tmp/same-model-server.log 2>&1 &
  started=$!
  sleep 1
fi

DENO=${DENO:-$(command -v deno || true)}
if [ -n "$DENO" ]; then
  say "Deno"
  BASE=$BASE "$DENO" run -A --node-modules-dir=manual --location "$BASE/" hosts/deno-run.mjs
else
  say "Deno: not installed, skipped"
fi

CHROME=${CHROME:-$(command -v google-chrome || command -v chromium || true)}
if [ -n "$CHROME" ]; then
  say "Chromium (headless, live page)"
  CHROME=$CHROME BASE=$BASE node hosts/browser-run.mjs || echo "browser leg failed"
else
  say "Chromium: not installed, skipped"
fi

CARGO=${CARGO:-$(command -v cargo || true)}
if [ -z "${SKIP_NATIVE:-}" ] && [ -n "$CARGO" ]; then
  say "Native Rust (crates.io traverse-runtime 0.17.1 + traverse-embedder 0.17.1)"
  export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-${TMPDIR:-/tmp}/same-model-native-target}
  if (cd native && "$CARGO" build --release --quiet); then
    "$CARGO_TARGET_DIR/release/model-refusals-native" . || true
  else
    echo "native build failed"
  fi
else
  say "Native Rust: skipped"
fi

DOTNET=${DOTNET:-$(command -v dotnet || true)}
if [ -z "${SKIP_DOTNET:-}" ] && [ -n "$DOTNET" ]; then
  say ".NET 8 (NuGet TraverseEmbedder 0.17.1)"
  (cd dotnet && DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 "$DOTNET" run -c Release -- ..) || echo ".NET leg failed"
else
  say ".NET 8: skipped"
fi

if [ -z "${SKIP_MCP:-}" ]; then
  say "Agent host (traverse-mcp 0.17.1 release binary, Mode A)"
  if MCP_HOME=$(bash hosts/mcp-setup.sh | tail -1); then
    MCP_HOME=$MCP_HOME node hosts/mcp-run.mjs || echo "agent leg failed"
  else
    echo "traverse-mcp setup failed, skipped"
  fi
fi

say "Compare (reference = Spec 138 / contract)"
node hosts/compare.mjs
node hosts/report.mjs

if [ -n "$CHROME" ]; then
  say "Screenshots"
  CHROME=$CHROME BASE=$BASE node hosts/screenshots.mjs
fi

if [ -n "$started" ] && [ -z "${KEEP_SERVER:-}" ]; then
  kill "$started"
else
  echo "live page: $BASE"
fi
echo "report: docs/report.html · proof: proof/compare.json · pack: conformance/model-refusals.json"
