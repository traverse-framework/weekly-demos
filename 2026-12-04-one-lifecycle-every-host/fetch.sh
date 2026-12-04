#!/usr/bin/env bash
# Re-download the one published input this demo needs: runtime.wasm (Traverse v0.17.1). No catalog.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p published bundle/runtime
R=https://github.com/traverse-framework/traverse/releases/download/runtime-wasm-v0.17.1
curl -fsSL $R/runtime.wasm -o bundle/runtime/runtime.wasm
curl -fsSL $R/runtime.wasm.sha256 -o bundle/runtime/runtime.wasm.sha256
curl -fsSL $R/runtime-release.json -o published/runtime-release.json
npm install --no-audit --no-fund
node hosts/make-bundle.mjs
