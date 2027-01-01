# 2027-01-01 · Live model hot-swap

**Teams need to retire AI models without taking their services down.** Replacing a model across browsers, edge APIs and backend services usually requires separate rollout logic in each language. If one host accepts a bad replacement, or keeps running a retired model, the whole upgrade is unsafe. This demo moves a handwritten-digit service from one real Hugging Face model to another while each host keeps running. Across Node, Deno, Chromium, Native Rust and .NET 8, **50/50 checks passed**, **40/40 routed requests succeeded**, and all five hosts produced the same audit hash. The hosts refused **20 unsafe registrations**, and revoked v1 could neither run nor be reloaded. Direct calls to revoked v1 made **0 downstream calls**.

Part of **[traverse-framework/weekly-demos](https://github.com/traverse-framework/weekly-demos)**, see the [repo README](https://github.com/traverse-framework/weekly-demos/blob/main/README.md) and [topic index](https://github.com/traverse-framework/weekly-demos/blob/main/INDEX.md).

## Outcome at a glance

![Live model hot-swap dashboard](docs/screenshots/01-hero.png)

## Run it

```bash
./run.sh
```

Open **http://127.0.0.1:8785** to run the upgrade live in your browser, or open the self-contained [static report](docs/report.html). The command leaves the local server running. Set `PORT` to use another port. `OFFLINE=1 ./run.sh` uses the shipped minimal catalog instead of rebuilding it from the live registry.

## What happens

Every host starts with only v1 registered and keeps **one running model host** through ten phases:

1. v1 serves a handwritten digit.
2. v1 is marked `deprecated`. The runtime returns the deprecation reason, which names the exact v2 replacement and its digest. v1 still serves.
3. A v2 manifest changed after signing is refused: `signature_invalid`.
4. v2 WASM with one flipped bit is refused: `digest_mismatch`.
5. A demo-only candidate whose signed rights prohibit commercial use is refused: `rights_policy_denied`.
6. The valid v2 is registered and prepared. Only then does the host switch routing to the replacement named in the deprecation record.
7. v1 is revoked. v2 continues to serve.
8. A direct call pinned to v1 fails with `model_unavailable` / `package_revoked`, with no downstream call.
9. Reloading revoked v1 is refused, and calling it fails again.
10. v2 serves another image.

The same input shows why the upgrade matters for this example. Both models read the image as 5, but v1 is 68.3% confident and v2 is 97.1%. The unchanged downstream capability `classification/classification.outcome-resolve@1.1.0` therefore sends v1's result to human review (state `unknown`) and accepts v2's result (state `provisional`) at a 95% threshold.

![Cross-host matrix](docs/screenshots/02-matrix.png)

![Audit trace](docs/screenshots/03-trace.png)

## Models and contracts

| Package | Source | License |
| --- | --- | --- |
| `demo.hf-digits@1.0.0` (v1) | [vtemplier/LeNet_MNIST](https://huggingface.co/vtemplier/LeNet_MNIST/tree/33bdb7d04703ad9cbc1b302376222c48fca7e57c) | MIT |
| `demo.hf-digits@2.0.0` (v2) | [onnxmodelzoo/mnist-12](https://huggingface.co/onnxmodelzoo/mnist-12/tree/1cd752f4a3d818fa215aa621c78b8a10a4a1a3a5) | Conflicting: Apache-2.0 or MIT (see note below) |
| `demo.hf-digits@2.0.1` (negative test) | Same v2 WASM, with demo-only rights metadata that prohibits commercial use | Not the publisher's license terms |

**v2 license conflict.** The Hugging Face metadata for [`onnxmodelzoo/mnist-12` at commit `1cd752f4`](https://huggingface.co/onnxmodelzoo/mnist-12/tree/1cd752f4a3d818fa215aa621c78b8a10a4a1a3a5) lists Apache-2.0, while its model card text says MIT, and both are permissive. The signed v2 manifest and the signed demo-only 2.0.1 manifest declare `Apache-2.0`, following the Hugging Face metadata. They remain unchanged so that their signatures and digests still match the recorded results. The dashboard and report show the license declared in those manifests. We have not resolved which license the publisher intended for v2.

Both original ONNX files are in `sources/`, pinned by commit and SHA-256. They were packaged on the published Traverse v0.17.1 ONNX runner. Inputs are MNIST test images from Hugging Face `ylecun/mnist`; predictions are checked against ONNX Runtime reference outputs.

All hosts use the same `model/model.execute@1.0.0` contract. Node, Deno, Chromium and Native Rust execute the same `model.execute` WASM capability; every host, including `traverse-mcp`, executes the same downstream classification WASM. See the gaps below for .NET.

The packages were signed with a throwaway demo key. **Only the public verification key ships**, in `published/models.json`. This demo key has no production trust. Hugging Face publishers did not sign these Traverse packages.

## Hosts

| Host | Result | Execution path |
| --- | --- | --- |
| Node 24 | 10/10 | `traverse-embedder-web` BundleEmbedder and `model.execute` WASM |
| Deno 2.9 | 10/10 | Same web SDK and WASM |
| Chromium | 10/10 | Same web SDK, executed live by the dashboard |
| Native Rust | 10/10 | `traverse-runtime` WasmExecutor and `ExactModelMediatedConnector` with `model.execute` WASM |
| .NET 8 | 10/10 | `ExactModelHost` direct model execution; downstream WASM through `WasmtimeRuntimeBridge` |
| `traverse-mcp` | Model execution unavailable | 10/10 model calls failed closed; 8 independent downstream replays matched |

The audit hash chain in `proof/compare.json` is computed by the report builder from each host's recorded evidence, excluding timings. All five chains end in `b8b59b1f45d6975ba6bf288da9cc837f34ac9895316eae6cc298436fa6f5c653`.

## Catalog: only what the demo runs

`published/catalog.json` contains **2 of 259** live registry entries, listed in `catalog.allowlist`: `model/model.execute@1.0.0` and `classification/classification.outcome-resolve@1.1.0`. It is built by `tools/minimal-catalog.mjs`. A missing entry fails the build. The `traverse-mcp` sync state and cache stay in a temporary directory outside this tree; the cache contains only the same two capabilities and is not packaged.

## Files

- `run.sh`: run every host, compare results, build the report and capture screenshots.
- `fetch.sh`: restore the published runtime and catalog inputs.
- `conformance/scenarios.json`: the ten phases and replacement metadata.
- `hosts/`, `native/`, `dotnet/`: host implementations.
- `proof/`: recorded results and comparison.
- `tools/build-models.py`: recreate and sign model packages. Its output was verified byte for byte against Traverse's published `digits-onnx-1.0.0` WASM when given that model's original ONNX file.

To recreate the models (requires the Python package `cryptography`), download the [v0.17.1 ONNX runner](https://github.com/traverse-framework/traverse/releases/tag/onnx-runner-v0.17.1) and run:

```bash
python3 tools/build-models.py --runner /path/to/runner.wasm --sources sources --resign
```

Rebuilding creates a new ephemeral demo key in memory, signs the packages, writes the new public key to `published/models.json`, and discards the signing key when the process exits. If the manifest bytes are unchanged, their digests and pins remain the same.

## Honest gaps

- **Routing is demo application code.** Traverse v0.17.1 verifies and enforces each exact package. It has no structured replacement field for deprecation (`PackageStatusEntry` contains only `status` and `reason`) and does not switch routes automatically. All candidate pins are provisioned at host startup.
- **Continuity was tested with sequential requests.** Each host registered and prepared v2 before changing its route. Native Rust took about 3.5 seconds to prepare v2 in one recorded run, versus about 0.3 seconds in Node. The demo does not serve concurrent traffic during preparation and is not a load test.
- **`traverse-mcp` v0.17.1** fails every `model.execute` call with `registry_registration_failed: missing_required_connector: traverse.model-runtime 2.3.0`. Its downstream results replay Node's predictions independently.
- **Native Rust** `BundleEmbedder` lacks `activate_mediated_connector`, so the native host uses lower-level runtime APIs.
- **.NET 8** `BundleEmbedder` lacks `activateMediatedConnector`, so .NET runs the signed models directly and does not run the `model.execute` WASM.
- The minimal-catalog tool removed three metadata fields from the classification contract to avoid redistributing private information. That entry's `contract_digest` refers to the upstream contract; the WASM bytes still match their catalog digest.
- Status changes are local to each host. The demo applies the same scenario to each one; there is no shared revocation broadcast.
- Two different publishers' models are used. The selected examples do not establish which model is more accurate in general.
- Swift and Kotlin hosts were not run.
