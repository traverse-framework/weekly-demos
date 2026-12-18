#!/usr/bin/env bash
# Re-download every published Traverse v0.17.1 input (no git checkout required).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p published/package bundle/runtime

R=https://github.com/traverse-framework/traverse/releases/download/runtime-wasm-v0.17.1
curl -fsSL "$R/runtime.wasm" -o bundle/runtime/runtime.wasm
curl -fsSL "$R/runtime.wasm.sha256" -o bundle/runtime/runtime.wasm.sha256
curl -fsSL "$R/runtime-release.json" -o published/runtime-release.json

B=https://raw.githubusercontent.com/traverse-framework/traverse/v0.17.1
for f in model.manifest.json model.wasm model.sig.json; do
  curl -fsSL "$B/fixtures/models/digits-onnx-1.0.0/$f" -o "published/package/$f"
done
curl -fsSL "$B/fixtures/models/conformance/signed-digits-onnx.json" -o published/package/vector.json
curl -fsSL "$B/fixtures/cross-host/model-execute-v1/input.json" -o published/input.json

# Minimal catalog only: the full registry catalog is fetched into a temp dir outside this tree,
# filtered to catalog.allowlist, and deleted. Missing allowlisted entry = hard failure.
node tools/minimal-catalog.mjs --allowlist catalog.allowlist --out published/catalog.json

npm install --no-audit --no-fund --save-exact traverse-embedder-web@0.17.1
node hosts/make-bundle.mjs
