# 2026-11-27 · handwritten-cheque

**A signed model reads a handwritten cheque. A policy decides if it gets deposited. When the model is wrong, the money doesn't move.**

Mobile cheque deposit has one quiet failure: the model misreads a digit, nobody notices, and the wrong amount lands in an account. Here four Traverse catalog capabilities run as one governed chain, and the misread cheque is held for a human instead of deposited.

![hero](docs/screenshots/01-hero.png)

```bash
./run.sh        # or: npm run demo
```

That one command runs the chain on every host it finds (Node, Deno, headless Chrome, the native traverse-mcp agent host), compares them step by step, and writes `docs/report.html` plus `proof/*.json`. Node 22 is the only hard requirement.

## What happens

| Cheque | Model reads | Confidence policy (950 per mille) | `core.authorize` | Result |
| --- | --- | --- | --- | --- |
| `$740` clean handwriting | 7, 4, 0 at 99.9% each | all confident | allow, `auto-deposit-confirmed-read`, obligation `retain_cheque_image` | **Deposited $740.00 CAD** |
| `$25` messy 2 and 5 | **1** at 53.7%, **9** at 88.0% | both unsure | deny, `hold-for-human-review` | **Held.** The model alone would have deposited **$19.00** |

The 5 read as a 9 is the interesting one: the model is 88% sure and wrong. The policy, not the model, decides what happens next.

## The chain

| # | Catalog capability | WASM sha256 | Job |
| --- | --- | --- | --- |
| 1 | `model/model.execute@1.0.0` | `5ccfa372…4275` | runs the signed digits ONNX package (`traverse.digits-onnx@1.0.0`, `a7a8aa35…01d2`) once per digit |
| 2 | `classification/classification.outcome-resolve@1.1.0` | `a3d2c6d6…4b42` | turns each score into `provisional` or `unknown` under policy `cheque-read-v1` |
| 3 | `core/core.authorize@1.2.0` | `0c318fff…2e40` | allows or holds the deposit under policy `mobile-deposit-v1` |
| 4 | `formatting/formatting.format-currency@1.2.0` | `e6bcb6bd…89fd` | formats the amount the customer sees |

Host glue (UI and I/O only, all in `hosts/cheque-core.mjs`): slice the cheque into 8x8 digit frames, softmax the model's 10 logits into a label and a score, join the digits into an amount, and pass the combined read state to `core.authorize` as the resource type.

![chain trace](docs/screenshots/02-chain-trace.png)

## Same contracts, same WASM, same answers

| Host | How | Steps | Outcome |
| --- | --- | --- | --- |
| Node 22.22 | npm `traverse-embedder-web@0.17.1`, `NodeFsBundleLoader`, model guest in `worker_threads` | all 14 | identical |
| Deno 2.9.8 | same package, `FetchBundleLoader` over HTTP, default web Worker | all 14 | identical |
| Chromium 156 (headless) | the live page at `/#auto`, same code in the tab | all 14 | identical |
| traverse-mcp 0.17.1 | published release binary, native wasmtime, Mode A stdio agent host | the 9 policy steps | identical digests |

`proof/compare.json`: `web_hosts_identical: true`, every model output frame equals the signed conformance vector on every web host, and the native agent host produces the same input and output digest for all 9 policy steps. All four WASM files match the catalog digest and the native host's verified cache.

![cross-host proof](docs/screenshots/03-cross-host-proof.png)

## Freestyle fails closed

| An agent tries to... | Web hosts | Native agent host |
| --- | --- | --- |
| skip the review by adding `override: true` to the authorize call | `invalid_input` (contract rejects the extra field) | `execution_failed` (same contract violation, different code) |
| call a `cheque.force-deposit` capability that is not in the bundle | `target_not_found` | `not_found` |
| swap the signed model for an unpinned one | `pin_mismatch` | not run (no model connector) |
| deposit from another credit union | `matched_deny_rule` `tenant-isolation` | same |

## Files

| Path | What |
| --- | --- |
| `run.sh` | the one command |
| `hosts/cheque-core.mjs` | the chain, shared by Node, Deno and the browser |
| `hosts/node-run.mjs`, `hosts/deno-run.mjs`, `hosts/browser-run.mjs`, `hosts/mcp-run.mjs` | one file per host |
| `hosts/mcp-setup.sh` | downloads the traverse-mcp 0.17.1 release binary (checksum verified) and pins only the allowlisted capabilities, in a temp dir outside this tree |
| `hosts/compare.mjs`, `hosts/report.mjs`, `hosts/screenshots.mjs` | comparison, static report, headless screenshots |
| `catalog.allowlist`, `published/catalog.json` | minimal catalog: only the 4 capabilities used |
| `bundle/` | app manifest, the 4 catalog WASMs, `runtime.wasm` |
| `published/package/` | signed digits package and its conformance vector (public key only) |
| `proof/` | one JSON per host, plus `compare.json` |
| `docs/report.html` | static, self-contained report |

### Catalog: only what the demo runs

`published/catalog.json` holds only the 4 entries in `catalog.allowlist`, built by `tools/minimal-catalog.mjs` (the full registry catalog is downloaded to a temp dir outside this folder and deleted). A missing entry stops the build. `hosts/make-bundle.mjs` refuses any catalog that differs from the allowlist and any WASM whose sha256 differs from its catalog digest. No MCP sync state or cache ships in this folder; `hosts/mcp-setup.sh` rebuilds it outside the tree.

## Pins (verified 2026-11-27)

| | |
| --- | --- |
| Traverse | `v0.17.1` (tag `2fdce4a8`), still the latest release |
| npm | `traverse-embedder-web@0.17.1` |
| crates.io | `traverse-runtime`, `traverse-embedder`, `traverse-contracts`, `traverse-mcp` 0.17.1; `traverse-registry` 0.32.0 |
| `runtime.wasm` | `f2b1bebe89e5a779604feecb3bae2be1f94c6e8f67ab628838e04553f259306d` (release `runtime-wasm-v0.17.1`, runtime 0.17.1, bridge 1.1.0) |
| traverse-mcp | release `traverse-mcp-v0.17.1`, linux x86_64 binary `137529159c12…6e46`, registry index `index-v434` |
| catalog | 259 entries at registry.traverse-framework.com |
| signed model | `traverse.digits-onnx@1.0.0`, package `a7a8aa35…01d2`, `model.wasm` `954ca59b…10a9`, Traverse test signing key |

## Honest gaps

- Digit images are real handwritten digits (UCI Optical Recognition of Handwritten Digits, CC BY 4.0) from the signed conformance vector, one image per digit value. A "cheque" is a sequence of those images, not a scanned cheque.
- The native agent host runs only the three policy steps. `model.execute` there fails with `missing_required_connector: traverse.model-runtime 2.3.0`. Its policy inputs use scores decoded from the signed vector's output frames, the same frames the web hosts' model output must equal.
- The override attempt fails closed everywhere, but the native host reports `execution_failed` where web hosts report `invalid_input`.
- No amount limit in the policy.
- The signed digits package uses the v0.17.1 test signing key. Main has since moved to a production-signed `digits-mlp-1.0.1` (unreleased).
- Node needs a small `worker_threads` adapter for the model Worker (`hosts/node-worker.mjs`).
