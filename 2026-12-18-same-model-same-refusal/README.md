# 2026-12-18 · Same model, same refusal

**If a tampered model, an untrusted key, a revoked package, or a malformed tensor reaches production, every runtime in your stack should refuse it for the exact same reason.**

When teams ship ML models across browser tabs, Node APIs, Deno edge workers, Rust services, .NET backends, and agent hosts, safety checks quietly diverge. One host validates the signature, another skips the digest, a third forgets the kill switch. This demo sends the exact same 12 supply-chain, governance, contract, and lifecycle mistakes plus 2 valid controls to the exact same signed ONNX model package (`traverse.digits-onnx@1.0.0`) and published catalog WASM capability (`model/model.execute@1.0.0`) across 6 Traverse v0.17.1 runtimes, grading every single answer against the Spec 138 contract (never against another host).

**Outcome across 84 executions (14 cases x 6 hosts):**
- **0 fail-open cells.** Not a single host executed a tampered, untrusted, revoked, undeclared-usage, rights-mismatched, or malformed-frame request.
- **68 / 84 exact Spec 138 / contract matches.** Node 24, Deno 2.9, and Chromium agree 14/14. Native Rust matches 12/14 (1 code drift, 1 missing embedder surface). .NET 8 matches 13/14 (1 post-dispose code drift). `traverse-mcp` Mode A fails closed on 14/14 (blocking at registration because Mode A does not yet activate `traverse.model-runtime`).
- **2 / 2 bit-identical 56-byte ONNX output tensors** across all 5 model-capable hosts (Node, Deno, Chromium, Native Rust, .NET 8) on both valid controls, each returning verified `model_evidence`.

![Hero summary](docs/screenshots/01-hero.png)

## Run it in one command

```bash
./run.sh
```

`./run.sh` installs `traverse-embedder-web@0.17.1`, verifies the minimal catalog and signed model package digests, executes every host present on your machine (Node, Deno, headless Chromium, Native Rust, .NET 8, and `traverse-mcp`), grades every cell against Spec 138, generates `docs/report.html`, and captures screenshots.

To keep the interactive dashboard running on `http://127.0.0.1:8783`:

```bash
KEEP_SERVER=1 ./run.sh
# or start the server directly:
PORT=8783 node server.mjs
```

No browser or toolchain handy? Open the self-contained static fallback report at [`docs/report.html`](docs/report.html).

## 6-host x 14-case conformance matrix

![6-host x 14-case model refusal matrix](docs/screenshots/02-matrix.png)

| Host | Runtime / Package (published v0.17.1) | Exact | Reason drift | Host gap | Fail open |
| --- | --- | ---: | ---: | ---: | ---: |
| Node 24 | `traverse-embedder-web@0.17.1` (`NodeFsBundleLoader`) | 14 / 14 | 0 | 0 | 0 |
| Deno 2.9 | `traverse-embedder-web@0.17.1` (`FetchBundleLoader`) | 14 / 14 | 0 | 0 | 0 |
| Chromium | `traverse-embedder-web@0.17.1` (live browser WASM) | 14 / 14 | 0 | 0 | 0 |
| Native Rust | `traverse-runtime 0.17.1` + `traverse-embedder 0.17.1` (Wasmtime) | 12 / 14 | 1 | 1 | 0 |
| .NET 8 | NuGet `TraverseEmbedder 0.17.1` (`ExactModelHost` + Wasmtime .NET) | 13 / 14 | 1 | 0 | 0 |
| `traverse-mcp` | `traverse-mcp-v0.17.1` release binary (Mode A stdio) | 1 / 14 | 2 | 11 | 0 |
| **Total** | **6 hosts x 14 cases = 84 cells** | **68 / 84** | **4** | **12** | **0** |

## What is tested (conformance/model-refusals.json)

1. **Controls (2):** `01-ok-digits-0`, `02-ok-digits-1` (two distinct 272-byte handwritten digit input frames; must return `status: ok`, exact 56-byte golden tensor bytes, and `model_evidence`).
2. **Supply-chain & trust-root mistakes (5):** `03-connector-unavailable` (unactivated `traverse.model-runtime`), `04-pin-mismatch` (wrong pinned digest), `05-digest-mismatch` (1-bit flip in `model.wasm`), `06-key-untrusted` (empty trust root), `07-signature-invalid` (1-bit flip in `model.sig.json`).
3. **Governance & rights mistakes (3):** `08-package-revoked` (host kill-switch status map), `09-usage-undeclared` (missing `model_usage`), `10-rights-mismatch` (pin demands MIT while manifest declares CC-BY-4.0).
4. **Runtime integrity, contract & lifecycle mistakes (4):** `11-tampered-capability-wasm` (1-bit flip in `model-execute-agent.wasm`), `12-invalid-input-missing-field` (omitted `model_ref`), `13-frame-mismatch` (4-byte malformed tensor `0xdeadbeef`), `14-call-after-shutdown` (call after `shutdown()` / `Dispose()`).

![Case evidence inspector and honesty notes](docs/screenshots/03-details.png)

## Honest v0.17.1 findings and product gaps

- **Rust `traverse-embedder 0.17.1` cannot activate mediated connectors on `BundleEmbedder`.** Loading a bundle containing `model/model.execute@1.0.0` fails closed at init with `no connector binding declared for required connector traverse.model-runtime` (case 14). Native Rust hosts must drop down to `traverse-runtime 0.17.1`'s `ExactModelMediatedConnector` + `WasmExecutor` for governed model execution, which also bypasses `runtime.wasm`'s schema validator so case 12 returns `invalid_request` (from the guest) instead of `invalid_input`.
- **.NET `TraverseEmbedder 0.17.1` has `ExactModelHost`, not mediated `BundleEmbedder`.** `ExactModelHost` (backed by native `libtraverse_dotnet_host.so`) matches all Spec 138 governance and tensor controls bit-identically, `InMemoryRegistryCache.Prepare` blocks tampered capability WASM, and `WasmtimeRuntimeBridge` refuses unbound `model.execute` with `connector_unavailable`. Calling `ExecuteAsync` after `Dispose()` fails closed with `ExactModelException` (`invalid_handle`) rather than `runtime_stopped`.
- **`traverse-mcp 0.17.1` Mode A has no Spec 138 model runtime yet.** Mode A verifies catalog WASM digests (`registry_artifact_digest_mismatch` on case 11), honors `shutdown` (`no_reply_after_shutdown` on case 14), and fails closed at registration (5 ms) on every `model.execute` call with `registry_registration_failed: missing_required_connector: traverse.model-runtime 2.3.0`.

## Runtime pins & provenance (public keys only)

- **Traverse version:** `v0.17.1` across npm `traverse-embedder-web@0.17.1`, crates.io `traverse-runtime@0.17.1` + `traverse-embedder@0.17.1`, NuGet `TraverseEmbedder@0.17.1`, `runtime-wasm-v0.17.1`, and `traverse-mcp-v0.17.1`.
- **Catalog capability:** `model/model.execute@1.0.0` (`sha256:5ccfa3721db61b42a598d703c2a110c57beaf57cde26e1c5cb7f9c5fbc8b4275`), built via `catalog.allowlist` + `tools/minimal-catalog.mjs` (1 of 259 registry entries).
- **Signed ONNX model package:** `traverse.digits-onnx@1.0.0` (UCI Optical Recognition of Handwritten Digits MLP exported to ONNX and packaged on Traverse's ONNX runner guest, CC-BY-4.0, fetched verbatim from `traverse-framework/traverse@v0.17.1/fixtures/models/digits-onnx-1.0.0`). Manifest digest `sha256:a7a8aa35c79ed38e7e2646d1b4f531e5d3167949ac8bd3e4efc8bfd678b901d2`, WASM digest `sha256:954ca59b005699efcd126cde69446c7a935bfccd9561dd248ddd844246ea10a9`.
- **Keys:** Public Ed25519 verification key only (`ed25519:455dffb093163d8439b544cc4f0ea79e33a07b20594c4739a8bbb4c0819d2d67`). Public verification keys only; no signing secrets exist anywhere in this repository or tarball.
