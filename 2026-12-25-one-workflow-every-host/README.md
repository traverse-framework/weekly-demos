# 2026-12-25 · One workflow, every host

**A signed model gets revoked mid-incident. On every host, the cheque workflow stops at step 1 and nothing downstream runs.**

When an AI-assisted workflow runs in a web app, a backend service, a .NET system and an agent tool, pulling a bad model usually means chasing four codebases and hoping nothing downstream keeps calling it. Here the same 4 published catalog WASM capabilities and the same signed ONNX package (`traverse.digits-onnx@1.0.0`) run on **Node, Deno, Chromium, Native Rust, .NET 8 and traverse-mcp** on **Traverse v0.17.1**. Outputs match byte for byte, and a host-owned status switch stops a revoked model at step 1 with **0 downstream capability calls**.

Part of **[traverse-framework/weekly-demos](https://github.com/traverse-framework/weekly-demos)**, see the [repo README](../README.md) (week table) and [topic index](../INDEX.md).

## Outcome at a glance

![Hero & Live Kill-Switch Controls](docs/screenshots/01-hero.png)

![6-Host x 4-Scenario Conformance Matrix](docs/screenshots/02-matrix.png)

![Step-by-Step Execution Trace & Blast-Radius Proof](docs/screenshots/03-trace.png)

## Run it

```bash
./run.sh
```

Then open **http://127.0.0.1:8784** in Chromium. The page automatically executes all 4 scenarios live in Chromium using `traverse-embedder-web@0.17.1`, saves `proof/chromium.json` via `POST /api/browser-proof`, and immediately regenerates `docs/report.html` with all 6 hosts.

## The 4-step composed workflow

Every host runs the same 4 published catalog capabilities (allowlisted via `catalog.allowlist`, 4 of 259 registry entries):

1. `model/model.execute@1.0.0` (signed ONNX model `traverse.digits-onnx@1.0.0` classifies a handwritten cheque digit)
2. `classification/classification.outcome-resolve@1.1.0` (checks digit confidence against `minimum_score_millis: 950`)
3. `core/core.authorize@1.2.0` (enforces mobile deposit policy: `$500 CAD` auto-deposit limit + tenant isolation)
4. `formatting/formatting.format-currency@1.2.0` (formats the approved CAD payout amount)

## 4 deterministic scenarios

| Scenario | Host Model Status | Cheque Input | Expected & Observed Outcome | Downstream Calls |
|---|---|---|---|---|
| `active-approved` | `active` | Digit `4` ($400 CAD, within $500 limit) | All 4 steps succeed, 56B ONNX tensor `4c6e6fda454d...`, authorized `allow`, formatted `$400.00` | 3 / 3 |
| `active-policy-denied` | `active` | Digit `9` ($900 CAD, over $500 limit) | Steps 1 & 2 succeed, Step 3 denies (`deny-over-limit`), Step 4 skipped (0 payout) | 2 / 3 |
| `deprecated-warned` | `deprecated` | Digit `4` ($400 CAD, same as Scenario 1) | Step 1 succeeds with identical 56B tensor `4c6e6fda454d...` + `model_evidence.status = "deprecated"` and retirement reason; Steps 2-4 complete | 3 / 3 |
| `revoked-kill-switch` | `revoked` | Digit `4` ($400 CAD, same as Scenario 1) | Step 1 fails closed immediately (`code = "model_unavailable"`, `reason = "package_revoked"`); Steps 2, 3, and 4 never execute | **0 / 3** |

## Runtime version truth (Traverse v0.17.1, verified 2026-12-25)

- **Web / JS hosts (Node, Deno, Chromium):** `traverse-embedder-web@0.17.1` + `runtime.wasm` v0.17.1 + `ExactModelBrowserHost` + `exactModelMediatedConnector`.
- **Native Rust host:** crates.io `traverse-runtime@0.17.1` (`ExactModelHostConnector` + `ExactModelMediatedConnector` + `WasmExecutor`) + `traverse-contracts@0.17.1`.
- **.NET 8 host:** NuGet `TraverseEmbedder@0.17.1` (`ExactModelHost` backed by native `libtraverse_dotnet_host.so` + `WasmtimeRuntimeBridge` over `runtime.wasm`).
- **Agent host:** `traverse-mcp` v0.17.1 release binary in Mode A (verified public, JSON-RPC stdio).
- **Minimal catalog:** Built strictly via `tools/minimal-catalog.mjs` from `catalog.allowlist` (4/259 entries, zero private fields, zero signing keys in tree).

## Honest gaps

1. **`traverse-mcp` v0.17.1 Mode A:** Executes Steps 2, 3, and 4 natively over JSON-RPC stdio with byte-identical `output_sha256` digests, and fails closed on Step 1 (`registry_registration_failed: missing_required_connector: traverse.model-runtime 2.3.0`) because Mode A does not yet wire the mediated model-runtime connector.
2. **Native Rust (`traverse-embedder@0.17.1`):** `BundleEmbedder` does not yet expose `activate_mediated_connector`. Native Rust therefore executes the 4 catalog WASM modules directly through `traverse-runtime@0.17.1` `WasmExecutor` + `ExactModelMediatedConnector`.
3. **.NET 8 (`TraverseEmbedder@0.17.1`):** Does not yet expose `BundleEmbedder.activateMediatedConnector` for catalog `model.execute` WASM guests. Step 1 executes directly on `ExactModelHost` while Steps 2 to 4 execute on `WasmtimeRuntimeBridge` over `runtime.wasm`.
4. **Exact Spec 138 revoke error code:** In Traverse v0.17.1, flipping a package status to `revoked` fails closed with `code = "model_unavailable"` and `reason = "package_revoked"` across all 5 model-capable hosts (not `model_revoked`).
