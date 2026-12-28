#!/usr/bin/env bash
# Re-download every published input (no git checkout). Traverse v0.17.1.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p published bundle/runtime
R=https://github.com/traverse-framework/traverse/releases/download/runtime-wasm-v0.17.1
curl -fsSL $R/runtime.wasm -o bundle/runtime/runtime.wasm
curl -fsSL $R/runtime.wasm.sha256 -o bundle/runtime/runtime.wasm.sha256
curl -fsSL $R/runtime-release.json -o published/runtime-release.json
# Minimal catalog only: the full registry catalog is fetched into a temp dir outside this tree,
# filtered to catalog.allowlist, and deleted. Missing allowlisted entry = hard failure.
node tools/minimal-catalog.mjs --allowlist catalog.allowlist --out published/catalog.json
npm install --no-audit --no-fund
# make-bundle downloads each allowlisted capability WASM from its catalog artifact URL and checks the digest
node hosts/make-bundle.mjs
