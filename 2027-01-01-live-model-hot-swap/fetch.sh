#!/usr/bin/env bash
# Restore published Traverse v0.17.1 runtime and catalog inputs.
# The two demo-signed model packages ship in published/; see tools/build-models.py to recreate them.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p bundle/runtime published
R=https://github.com/traverse-framework/traverse/releases/download/runtime-wasm-v0.17.1
curl -fsSL "$R/runtime.wasm" -o bundle/runtime/runtime.wasm
curl -fsSL "$R/runtime.wasm.sha256" -o bundle/runtime/runtime.wasm.sha256
curl -fsSL "$R/runtime-release.json" -o published/runtime-release.json

CATALOG_TOOL="${CATALOG_TOOL:-tools/minimal-catalog.mjs}"
node "$CATALOG_TOOL" --allowlist catalog.allowlist --out published/catalog.json
npm ci --no-audit --no-fund
node hosts/make-bundle.mjs
node tools/verify.mjs
for f in published/v1/model.wasm published/v2/model.wasm published/models.json; do
  [ -f "$f" ] || { echo "missing signed model package: $f (recreate with tools/build-models.py)"; exit 1; }
done
