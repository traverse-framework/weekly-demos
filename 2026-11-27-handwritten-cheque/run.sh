#!/usr/bin/env bash
# One command: ./run.sh  (or npm run demo)
# Runs the handwritten-cheque chain on every host it can find, compares, renders the report.
#   Node 22 (required) · Deno (if installed) · headless Chrome (if installed) · traverse-mcp 0.17.1 native (downloaded)
# Env: PORT (8780), DENO, CHROME, SKIP_MCP=1, KEEP_SERVER=1
set -euo pipefail
cd "$(dirname "$0")"
PORT=${PORT:-8780}; BASE="http://127.0.0.1:$PORT"
say() { printf '\n== %s\n' "$*"; }
[ -d node_modules/traverse-embedder-web ] || npm install --no-audit --no-fund
[ -f bundle/app.manifest.json ] || bash fetch.sh
node hosts/make-bundle.mjs >/dev/null   # re-checks minimal catalog + every WASM digest
say "Node"; node hosts/node-run.mjs
started=""
if ! curl -fsS "$BASE/api/status" >/dev/null 2>&1; then PORT=$PORT node server.mjs >/tmp/handwritten-cheque-server.log 2>&1 & started=$!; sleep 1; fi
DENO=${DENO:-$(command -v deno || true)}
if [ -n "$DENO" ]; then say "Deno"; BASE=$BASE "$DENO" run -A --node-modules-dir=manual --location "$BASE/" hosts/deno-run.mjs; else say "Deno: not installed, skipped"; fi
if command -v google-chrome >/dev/null || command -v chromium >/dev/null || [ -n "${CHROME:-}" ]; then say "Browser (headless Chrome)"; BASE=$BASE node hosts/browser-run.mjs || echo "browser leg failed"; else say "Browser: no Chrome, skipped"; fi
if [ -z "${SKIP_MCP:-}" ]; then say "Native agent host (traverse-mcp 0.17.1)"; if MCP_HOME=$(bash hosts/mcp-setup.sh | tail -1); then MCP_HOME=$MCP_HOME node hosts/mcp-run.mjs; else echo "traverse-mcp leg skipped"; fi; fi
say "Compare"; node hosts/compare.mjs
node hosts/report.mjs
if command -v google-chrome >/dev/null || command -v chromium >/dev/null || [ -n "${CHROME:-}" ]; then node hosts/screenshots.mjs; fi
if [ -n "$started" ] && [ -z "${KEEP_SERVER:-}" ]; then kill "$started"; else echo "live page: $BASE"; fi
echo "report: docs/report.html · proof: proof/compare.json"
