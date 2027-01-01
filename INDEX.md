# Topic / example index

Search-friendly map of weekly demos by **theme** and **capability id**. Use this when you want an example, not a date.

Links point into dated folders under this repo.

---

## By theme

### Composition

- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): one 4-step cheque-deposit workflow (`model.execute`, confidence policy, `core.authorize`, currency format) run as the same 4 catalog WASM capabilities and signed `traverse.digits-onnx@1.0.0` model on Node 24, Deno 2.9, live Chromium, Native Rust, .NET 8 and `traverse-mcp`, with a live model kill switch. All 5 model-capable hosts return bit-identical 56-byte ONNX tensors, Steps 2 to 4 give identical `output_sha256` digests across all 6 hosts, and a revoked model stops at Step 1 with 0 downstream calls (Traverse v0.17.1). Static report: [`docs/report.html`](2026-12-25-one-workflow-every-host/docs/report.html).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): four catalog capabilities run as one governed chain; a misread cheque is held for a human (Traverse v0.17.1). Blog: [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html).

### Governed model execution (`model.execute`)


- [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/): two signed Hugging Face ONNX models pinned through `model/model.execute@1.0.0`; v1 is deprecated with replacement metadata, three unsafe candidates are refused, five hosts cut over to v2, and revoked v1 fails closed. Identical audit evidence on Node, Deno, Chromium, Native Rust and .NET 8; `traverse-mcp` blocks model execution because it lacks the model-runtime connector (Traverse v0.17.1). Static report: [`docs/report.html`](2027-01-01-live-model-hot-swap/docs/report.html).
- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): the host status map for the signed ONNX package flips from `active` to `deprecated` to `revoked` on a live host. Deprecated runs keep `model_evidence.status = "deprecated"` and the retirement reason; revoked runs fail closed at Step 1 with `model_unavailable` / `package_revoked` on all 5 model-capable hosts (v0.17.1, Spec 138).
- [2026-12-18-same-model-same-refusal](2026-12-18-same-model-same-refusal/): 12 supply-chain, governance, contract and lifecycle mistakes plus 2 valid controls on catalog `model/model.execute@1.0.0` with the signed `traverse.digits-onnx@1.0.0` package, across Node 24, Deno 2.9, Chromium, Native Rust, .NET 8 and `traverse-mcp`. No host fails open (0 of 84 cells), 68 of 84 cells match Spec 138 exactly, and all 5 model-capable hosts return bit-identical 56-byte output tensors (Traverse v0.17.1, Spec 138). Static report: [`docs/report.html`](2026-12-18-same-model-same-refusal/docs/report.html).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): signed digits model plus confidence policy, `core.authorize`, and currency format; the $25 misread (model says $19) is held (Traverse v0.17.1).
- [2026-11-06-product-path-model-execute](2026-11-06-product-path-model-execute/): Oct 16 red badge closed: catalog `model/model.execute@1.0.0` runs on **published** `BundleEmbedder.activateMediatedConnector` + `submitAsync` (Browser UI + Node + HTTP loader); freestyle refusals identical; Traverse v0.16.2 / `runtime-wasm-v0.16.2`. Blog: [product-path-model-execute](https://traverse-framework.com/blog/product-path-model-execute.html).
- [2026-10-16-catalog-model-execute](2026-10-16-catalog-model-execute/): Catalog `model/model.execute@1.0.0` runs a signed ONNX package of `onnxmodelzoo/mnist-12` on **Browser, Node and Native**; 14 scenarios byte-identical; `usage_undeclared` / `key_untrusted` / `pin_mismatch` / `digest_mismatch` / `package_revoked` / `connector_unavailable` identical on every host. Honest gap: published `runtime.wasm` can't link `connector_invoke` (traverse#1719). Blog: [catalog-model-execute](https://traverse-framework.com/blog/catalog-model-execute.html).

### Signed exact-ref models (Spec 138)

- [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/): signed Hugging Face models are deprecated, unsafe replacements are refused, and each host cuts over to a verified replacement before the old model is revoked (Traverse v0.17.1).
- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): Spec 138 model lifecycle inside a composed workflow. Deprecation evidence is preserved and revocation stops the pipeline before any downstream capability runs (v0.17.1).
- [2026-12-18-same-model-same-refusal](2026-12-18-same-model-same-refusal/): Spec 138 governed ONNX execution graded case by case against the contract on 6 hosts. Supply-chain mistakes (`pin_mismatch`, `digest_mismatch`, `key_untrusted`, `signature_invalid`) and governance mistakes (`package_revoked`, `usage_undeclared`, `rights_mismatch`) fail closed on every host (v0.17.1).
- [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/): Same `digits-mlp-1.0.0` via Browser + Node + MCP-shaped agent façade; tamper → `digest_mismatch`, empty trust → `key_untrusted`, rights lie → `rights_mismatch`. Blog: [agent-mcp-exact-ref](https://traverse-framework.com/blog/agent-mcp-exact-ref.html).
- [2026-10-02-signed-exact-ref](2026-10-02-signed-exact-ref/): `digits-mlp-1.0.0` signed package; Browser+Node bit-identical; tamper → `digest_mismatch`. Blog: [signed-exact-ref-digits](https://traverse-framework.com/blog/signed-exact-ref-digits.html).

### Agent guardrails / deny authority

- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): override, fake deposit capability, swapped model, and cross-tenant agent all fail closed on Node, Deno, Chromium, and native traverse-mcp (v0.17.1).
- [2026-10-30-hash-converges](2026-10-30-hash-converges/): Agent on `traverse-mcp` built from traverse `main` 70f3ee7 (Mode A, cache from `traverse-mcp sync` against live `index-v412`, 232 records); five freestyle moves still → `not_found` / `registry_cache_entry_missing` / `invalid_request` / `not_found` / `registry_artifact_digest_mismatch`. Blog: [hash-converges](https://traverse-framework.com/blog/hash-converges.html).
- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): Agent talks to the **real published `traverse-mcp` 0.15.0** (built with `cargo install` from crates.io), Mode A stdio over a digest-verified registry cache (`index-v407`). $2.4M wire cheat → `deny` / `no_matching_rule`; five freestyle moves → `not_found` / `registry_cache_entry_missing` / `invalid_request` / `not_found` / `registry_artifact_digest_mismatch`. Blog: [agent-mcp-real-server](https://traverse-framework.com/blog/agent-mcp-real-server.html).
- [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/): MCP-shaped agent freestyle against a signed exact-ref model → fail-closed stable reasons. Façade over `ExactModelBrowserHost` under Node, not the Mode A `traverse-mcp` binary.
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): Same `core.authorize` WASM on Browser + Node; junior_analyst $2.4M treasury cheat → **deny**; agent proposes, runtime decides (v0.13.0 multi-host).
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Ops agent freestyles `junior_analyst` + `payments.transfer` on a $2.4M wire → **`deny` / `no_matching_rule`**. Agent proposes; runtime decides.

### Authorization (`core.authorize`)

- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): `core.authorize@1.2.0` allows the confirmed $740 deposit and holds the $25 misread for a human (v0.17.1).
- [2026-10-30-hash-converges](2026-10-30-hash-converges/): Same `core.authorize@1.2.0` WASM (`0c318fff…`) now gives one `policy_hash` (`51a64653…`) on Browser, Node and `traverse-mcp`; before: `2a126b86…` with v0.15.0-era `runtime.wasm`. Fix: RFC 8785 canonical input (traverse#1739, closes #1722). Unreleased main.
- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): Same `core.authorize@1.2.0` WASM (`0c318fff…`) on Browser, Node and `traverse-mcp`; deny/allow, reason, obligations and trace match. Finding: `policy_hash` differs (`2a126b86…` vs `51a64653…`) because `traverse-mcp` re-serializes input with sorted keys (traverse#1722).
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): Identical `authorize.wasm` bytes + matching deny/allow decisions across Browser and Node; digest fingerprint column for Swift/.NET/Kotlin.
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Pinned `core.authorize@1.2.0` evaluates role × action × amount; cheat path denied, legit path allowed with obligations.

### Browser embedder + `runtime.wasm`

- [2026-10-30-hash-converges](2026-10-30-hash-converges/): `traverse-embedder-web@0.15.0` (npm) with main's `runtime.wasm` (`ec49cb76…`) swapped into the bundle, vs the v0.15.0-era `a254c161…` as the before column.
- [2026-11-06-product-path-model-execute](2026-11-06-product-path-model-execute/): `traverse-embedder-web@0.16.2` BundleEmbedder + `runtime-wasm-v0.16.2` (`b313b5c5…`) activates `exactModelMediatedConnector` for catalog `model.execute`.
- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): `traverse-embedder-web@0.15.0` BundleEmbedder over `runtime.wasm` (`a254c161…`) on Browser; same npm package under Node.
- [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/): `traverse-embedder-web@0.14.0` `ExactModelBrowserHost` on Browser; same npm host under Node backs the Node proof and the agent MCP façade.
- [2026-10-02-signed-exact-ref](2026-10-02-signed-exact-ref/): `traverse-embedder-web@0.14.0` `ExactModelBrowserHost` + `registerPackage` on Browser; same npm host under Node (not a separate native CLI).
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): `traverse-embedder-web@0.13.0` + app-owned `runtime.wasm` (digest `a254c161…`) on Browser; same npm BundleEmbedder under Node.
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Host uses `traverse-embedder-web@0.12.0` + nested-wasmi `runtime.wasm` (digest-checked), same path as the product, not a hand WASI shim.

### Contract fail-closed / malformed input

- [2026-12-11-same-mistake-same-refusal](2026-12-11-same-mistake-same-refusal/): refusal conformance on 7 host runs. The same 17 mistakes plus 3 controls go to `formatting.format-currency@1.2.0` and `audio.privacy-risk-evaluate@1.1.1`. 0 of 17 mistakes are refused identically on all 7 host runs, 5 cells fail open on .NET 8 (two return a `$0.00` receipt, two privacy requests return `allow`), and no Traverse host enforced `maximum`, `minLength` or `enum`. Ships a reusable refusal conformance pack, `conformance/refusals.json` (v0.17.1). Static report: [`docs/report.html`](2026-12-11-same-mistake-same-refusal/docs/report.html).
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Host contract gate rejects malformed input **before** WASM runs (fail-closed).

### MFA / dual-control obligations

- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): Legit `treasury_ops` path → `allow` + MFA / dual_control on Browser, Node and `traverse-mcp`.
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): Legit `treasury_ops` path → `allow` + MFA / dual_control on both hosts.
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Legit `treasury_ops` path → `allow` **plus** MFA / dual-control obligations attached to the decision.

### Multi-host / same-bytes

- [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/): 10 upgrade phases on Node, Deno, Chromium, Native Rust and .NET 8, with 50/50 checks passed and the same audit hash; `traverse-mcp` blocks model execution (Traverse v0.17.1).
- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): 4 workflow scenarios on 6 hosts (Node 24, Deno 2.9, live Chromium, Native Rust, .NET 8, `traverse-mcp`); bit-identical 56-byte tensors on the 5 model-capable hosts and identical Step 2 to 4 output digests on all 6 (v0.17.1).
- [2026-12-18-same-model-same-refusal](2026-12-18-same-model-same-refusal/): 14 model cases on 6 hosts (Node 24, Deno 2.9, Chromium, Native Rust, .NET 8, `traverse-mcp`), 84 cells graded against Spec 138, never against another host; 0 fail open, and the 5 model-capable hosts agree bit for bit on both control outputs (v0.17.1).
- [2026-12-11-same-mistake-same-refusal](2026-12-11-same-mistake-same-refusal/): refusal conformance on Node, Deno, Chromium, native Rust (Production and Development), .NET 8 and `traverse-mcp`; 0 of 17 mistakes refused identically on all 7 host runs, 5 fail-open cells on .NET 8, and the web trio identical on 20 of 20 (v0.17.1).
- [2026-12-04-one-lifecycle-every-host](2026-12-04-one-lifecycle-every-host/): 11 compatible-lifecycle steps identical on Node, Deno, headless Chromium, native Rust (two postures) and .NET 8; first .NET and native-embedder week (v0.17.1).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): 4-capability chain identical step by step on Node, Deno, and headless Chromium; native traverse-mcp 0.17.1 matches all 9 policy-step digests.
- [2026-10-30-hash-converges](2026-10-30-hash-converges/): Before/after on four columns: Browser (v0.15.0-era) `2a126b86…` → Browser, Node and agent on main all `51a64653…`, full output byte-identical from unsorted caller input (RFC 8785, traverse#1739).
- [2026-11-06-product-path-model-execute](2026-11-06-product-path-model-execute/): Same catalog WASM + signed model on NodeFs and HTTP-loader paths under published 0.16.2 BundleEmbedder; Browser UI live.
- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): One `core.authorize` WASM on three hosts caught a determinism bug: decisions match, `policy_hash` splits on key order; sorted-key input is byte-identical everywhere (traverse#1722).
- [2026-10-16-catalog-model-execute](2026-10-16-catalog-model-execute/): Same catalog WASM + same signed model on Browser, Node and Native, one fingerprint (`12fea82f…`).
- [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/): Browser ↔ Node ↔ agent MCP façade bit-identical classify on one pin digest (`3068f3ae…`).
- [2026-10-02-signed-exact-ref](2026-10-02-signed-exact-ref/): Same signed model package on Browser + Node (`ExactModelBrowserHost` from `traverse-embedder-web@0.14.0`).
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): Same `authorize.wasm` digest and deny/allow JSON on Browser + Node; fingerprint column stands in for Swift/.NET/Kotlin (not run on Linux demo box). Traverse v0.13.0 / embedder-api 1.1.0 / Spec 139.

---

## By capability id

### `model/model.execute@1.0.0`


- [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/): upgrade from one signed Hugging Face ONNX model to another through the same `model.execute` contract (Traverse v0.17.1).
- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): first step of a 4-capability workflow, with deprecation evidence and a revoked kill switch across 6 hosts (v0.17.1).
- [2026-12-18-same-model-same-refusal](2026-12-18-same-model-same-refusal/): governed ONNX model refusals across 6 hosts, 0 of 84 fail open (v0.17.1).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): signed digits package, one run per digit, in a four-capability deposit chain. Blog: [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html).
- [2026-11-06-product-path-model-execute](2026-11-06-product-path-model-execute/): Published product path (no Spec 104 glue). Blog: [product-path-model-execute](https://traverse-framework.com/blog/product-path-model-execute.html).
- [2026-10-16-catalog-model-execute](2026-10-16-catalog-model-execute/): First cross-host run of the catalog governed-model capability over a signed ONNX package. Blog: [catalog-model-execute](https://traverse-framework.com/blog/catalog-model-execute.html).

### `traverse.digits-mlp@1.0.0` (exact-ref)

- [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/): Agent MCP tools + three fail-closed attacks. Blog: [agent-mcp-exact-ref](https://traverse-framework.com/blog/agent-mcp-exact-ref.html).
- [2026-10-02-signed-exact-ref](2026-10-02-signed-exact-ref/): Spec 138 signed pin; classify digit; fail-closed attack. Blog: [signed-exact-ref-digits](https://traverse-framework.com/blog/signed-exact-ref-digits.html).

### `classification/classification.outcome-resolve@1.1.0`

- [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/): v1 confidence of 68.3% goes to human review, while v2 confidence of 97.1% is accepted at the 95% threshold (Traverse v0.17.1).
- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): Step 2 of the composed workflow, checking digit confidence against the 950 per mille floor (v0.17.1).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): marks each digit read confident or unsure under a 950 per mille floor. Blog: [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html).

### `formatting/formatting.format-currency@1.2.0`

- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): Step 4 of the composed workflow, formatting the approved $400.00 CAD payout; skipped when policy denies or the model is revoked (v0.17.1).
- [2026-12-11-same-mistake-same-refusal](2026-12-11-same-mistake-same-refusal/): refusal cases for `formatting.format-currency@1.2.0`. On .NET 8 a missing `amount` and an `amount` sent as a string both return a `$0.00` receipt, and an extra field runs (v0.17.1).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): formats the deposited or held amount the customer sees. Blog: [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html).

### `core.authorize@1.2.0`

- [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/): Step 3 of the composed workflow, allowing the $400 deposit and denying the $900 deposit over the $500 limit with `deny-over-limit` (v0.17.1).
- [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/): allows or holds a mobile deposit from the combined read state after the signed model and confidence policy. Blog: [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html).
- [2026-10-30-hash-converges](2026-10-30-hash-converges/): One audit fingerprint on every host (traverse#1722 closed on main); `traverse-mcp sync`; five typed MCP refusals. Blog: [hash-converges](https://traverse-framework.com/blog/hash-converges.html).
- [2026-10-23-agent-mcp](2026-10-23-agent-mcp/): Real `traverse-mcp` 0.15.0 as the agent host; five typed MCP refusals; cross-host `policy_hash` finding. Blog: [agent-mcp-real-server](https://traverse-framework.com/blog/agent-mcp-real-server.html).
- [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/): Same WASM across hosts; agent treasury cheat blocked. Blog: [same-wasm-multi-host](https://traverse-framework.com/blog/same-wasm-multi-host.html).
- [2026-09-18-agent-blocked](2026-09-18-agent-blocked/): Agent freestyle → blocked; cheat / malformed / legit paths. Blog: [agent-freestyle-blocked](https://traverse-framework.com/blog/agent-freestyle-blocked.html).

---

## By date

- **2027-01-01** [`2027-01-01-live-model-hot-swap`](./2027-01-01-live-model-hot-swap/): live upgrade from a deprecated signed Hugging Face model to a signed replacement; 50/50 checks passed on 5 hosts, unsafe upgrades and revoked v1 fail closed (Traverse v0.17.1).
- **2026-12-25** [`2026-12-25-one-workflow-every-host`](./2026-12-25-one-workflow-every-host/): one 4-step composed workflow on 6 hosts with a live model kill switch; bit-identical 56-byte tensors on the 5 model-capable hosts, 0 downstream calls on revoke (v0.17.1).
- **2026-12-18** [`2026-12-18-same-model-same-refusal`](./2026-12-18-same-model-same-refusal/): same signed model, same refusals across 6 hosts; 12 mistakes plus 2 controls, 0 of 84 fail open, 68 of 84 exact (v0.17.1).
- **2026-12-11** [`2026-12-11-same-mistake-same-refusal`](./2026-12-11-same-mistake-same-refusal/): same 17 mistakes on 7 host runs including the `traverse-mcp` agent host; 0 of 17 refused identically everywhere, 5 fail-open cells on .NET 8, reusable refusal conformance pack (v0.17.1).
- **2026-12-04** [`2026-12-04-one-lifecycle-every-host`](./2026-12-04-one-lifecycle-every-host/): one compatible lifecycle, same ids, events and codes on Node, Deno, Chromium, native Rust and .NET (v0.17.1).
- **2026-11-27** [`2026-11-27-handwritten-cheque`](./2026-11-27-handwritten-cheque/): handwritten cheque, signed model plus policy chain, misread held (v0.17.1).

- **2026-11-13**: [`2026-11-13-kill-switch`](./2026-11-13-kill-switch/), Catalog `model.execute` runaway guest stopped mid-run by deadline and abort on Deno + Node; host ceilings refuse oversize packages (v0.17.0).

- **2026-11-06**: [`2026-11-06-product-path-model-execute`](./2026-11-06-product-path-model-execute/), Catalog `model.execute` on published BundleEmbedder Browser+Node; Oct 16 `connector_invoke` red badge closed (v0.16.2).

- **2026-10-30**: [`2026-10-30-hash-converges`](./2026-10-30-hash-converges/), Same `core.authorize@1.2.0` WASM, one `policy_hash` on Browser + Node + `traverse-mcp` (RFC 8785 canonical input, #1739); `traverse-mcp sync` against live `index-v412`; freestyle still fails closed (traverse main 70f3ee7, unreleased).

- **2026-10-23**: [`2026-10-23-agent-mcp`](./2026-10-23-agent-mcp/), Agent gets the real `traverse-mcp` 0.15.0 MCP server (Mode A, digest-verified cache) and still can't freestyle; `core.authorize@1.2.0` on Browser + Node + Agent; `policy_hash` finding (v0.15.0).

- **2026-10-16**: [`2026-10-16-catalog-model-execute`](./2026-10-16-catalog-model-execute/), Catalog `model.execute@1.0.0` over signed `mnist-12` on Browser + Node + Native; freestyle fail-closed with six stable reasons (v0.15.0).

- **2026-10-09**: [`2026-10-09-agent-mcp-exact-ref`](./2026-10-09-agent-mcp-exact-ref/), Agent MCP tools over signed exact-ref `digits-mlp-1.0.0`; freestyle fail-closed with `digest_mismatch` / `key_untrusted` / `rights_mismatch` (v0.14.0).

- **2026-10-02**: [`2026-10-02-signed-exact-ref`](./2026-10-02-signed-exact-ref/), Signed exact-ref `digits-mlp-1.0.0` on Browser + Node; tamper fail-closed (v0.14.0).

- **2026-09-25**: [`2026-09-25-same-wasm-hosts`](./2026-09-25-same-wasm-hosts/), Same WASM across hosts; agent treasury cheat blocked by `core.authorize@1.2.0` (v0.13.0).

| Date | Folder | Tags |
|------|--------|------|
| 2026-09-18 | [2026-09-18-agent-blocked](2026-09-18-agent-blocked/) | agent-guardrails, deny-authority, core.authorize, browser-embedder, runtime.wasm, contract-fail-closed, MFA, dual-control |
| 2026-09-25 | [2026-09-25-same-wasm-hosts](2026-09-25-same-wasm-hosts/) | multi-host, same-bytes, agent-guardrails, deny-authority, core.authorize, browser-embedder, runtime.wasm, MFA, dual-control |
| 2026-10-02 | [2026-10-02-signed-exact-ref](2026-10-02-signed-exact-ref/) | signed-exact-ref, same-bytes, multi-host, browser-embedder, runtime.wasm, digits-mlp, fail-closed |
| 2026-10-09 | [2026-10-09-agent-mcp-exact-ref](2026-10-09-agent-mcp-exact-ref/) | agent-guardrails, agent-mcp, signed-exact-ref, same-bytes, multi-host, browser-embedder, digits-mlp, fail-closed, key-untrusted, rights-mismatch |
| 2026-10-16 | [2026-10-16-catalog-model-execute](2026-10-16-catalog-model-execute/) | model-execute, catalog, signed-exact-ref, same-bytes, multi-host, native, agent-guardrails, fail-closed, onnx |
| 2026-10-23 | [2026-10-23-agent-mcp](2026-10-23-agent-mcp/) | agent-guardrails, agent-mcp, traverse-mcp, mode-a, deny-authority, core.authorize, multi-host, browser-embedder, runtime.wasm, MFA, dual-control, fail-closed, determinism |
| 2026-10-30 | [2026-10-30-hash-converges](2026-10-30-hash-converges/) | determinism, canonical-json, rfc8785, multi-host, agent-mcp, traverse-mcp, mode-a, registry-sync, core.authorize, browser-embedder, runtime.wasm, fail-closed |
| 2026-11-06 | [2026-11-06-product-path-model-execute](2026-11-06-product-path-model-execute/) | model-execute, catalog, product-path, mediated-connector, same-bytes, multi-host, browser-embedder, runtime.wasm, fail-closed, onnx |
| 2026-11-13 | [2026-11-13-kill-switch](2026-11-13-kill-switch/) | model-execute, kill-switch, mid-run-interruption, host-ceilings, worker, deadline, cancellation, catalog, multi-host, deno, node, model-resolver, fail-closed, onnx |
| 2026-11-27 | [2026-11-27-handwritten-cheque](2026-11-27-handwritten-cheque/) | composition, model-execute, core.authorize, classification.outcome-resolve, format-currency, signed-exact-ref, multi-host, deno, node, browser-embedder, traverse-mcp, native, fail-closed, onnx |
| 2026-12-04 | [2026-12-04-one-lifecycle-every-host](2026-12-04-one-lifecycle-every-host/) | compatible-lifecycle, kill, cancellation, multi-host, same-bytes, runtime.wasm, browser-embedder, deno, node, native, rust-embedder, dotnet, canonical-json, fail-closed |
| 2026-12-11 | [2026-12-11-same-mistake-same-refusal](2026-12-11-same-mistake-same-refusal/) | refusal-conformance, fail-closed, fails-open, contract-validation, json-schema, error-codes, multi-host, deno, node, browser-embedder, native, rust-embedder, dotnet, traverse-mcp, agent, tamper, security-posture, canonical-json, format-currency, privacy-risk-evaluate |
| 2026-12-18 | [2026-12-18-same-model-same-refusal](2026-12-18-same-model-same-refusal/) | model-execute, catalog, signed-exact-ref, spec-138, onnx, fail-closed, multi-host, same-bytes, browser-embedder, deno, node, native, rust-embedder, dotnet, traverse-mcp, kill-switch |
| 2026-12-25 | [2026-12-25-one-workflow-every-host](2026-12-25-one-workflow-every-host/) | composition, model-execute, kill-switch, model-lifecycle, deprecation, revocation, core.authorize, classification.outcome-resolve, format-currency, signed-exact-ref, spec-138, multi-host, same-bytes, browser-embedder, deno, node, native, rust-embedder, dotnet, traverse-mcp, fail-closed, onnx |
| 2027-01-01 | [2027-01-01-live-model-hot-swap](2027-01-01-live-model-hot-swap/) | model-execute, catalog, signed-exact-ref, spec-138, onnx, fail-closed, multi-host, same-bytes, browser-embedder, deno, node, native, dotnet, traverse-mcp, model-lifecycle, deprecation, revocation, classification.outcome-resolve, hugging-face |

Full week table (with blog links): [README.md](README.md).
