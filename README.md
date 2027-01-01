# Traverse weekly demos

Runnable progress demos for [Traverse](https://traverse-framework.com), one folder per week, shared in this repo (not a new repository each week).

This repository is **public**. Anyone can clone it and run a week locally. The story for each week is the blog post in the table (plus screenshots).

Each week shows a concrete capability path you can clone, install, and run locally. Prefer the [topic index](INDEX.md) when you are hunting for an *example* (guardrails, authorize, MFA, contract fail-closed, browser embedder, signed exact-ref, agent MCP, …) rather than a calendar date.

## How to run a week

You need Node (22 or newer for the one-command weeks). Clone once, then pick a folder:

```bash
git clone https://github.com/traverse-framework/weekly-demos.git
cd weekly-demos/<week-folder>
```

From 2026-11-27 on, each week is one command (Node 22+ required). It runs on every host it finds on your machine (Node, Deno, headless Chromium, native Rust, .NET 8, `traverse-mcp`, depending on the week), skips the ones you don't have, and writes `docs/report.html`:

```bash
./run.sh        # or: npm run demo
```

Earlier weeks (2026-09-18 to 2026-11-13) start a local server instead:

```bash
npm install
npm start       # open the URL it prints; each week uses its own port
```

Most of the earlier weeks also have `npm run smoke` for a Node-only check without a browser. Ports, extra host steps, screenshots, and honest gaps are in that week's `README.md`.

## Table of contents

| Date | Folder | One-line | Capability | Blog |
|------|--------|----------|------------|------|
| 2026-09-18 | [`2026-09-18-agent-blocked`](2026-09-18-agent-blocked/) | Agent freestyle gets blocked (junior_analyst $2.4M wire deny) | `core.authorize@1.2.0` | [agent-freestyle-blocked](https://traverse-framework.com/blog/agent-freestyle-blocked.html) |
| 2026-09-25 | [`2026-09-25-same-wasm-hosts`](2026-09-25-same-wasm-hosts/) | Same `core.authorize` WASM on Browser + Node (+ digest fingerprint); $2.4M wire cheat denied, Traverse v0.13.0 multi-host | `core.authorize@1.2.0` | [same-wasm-multi-host](https://traverse-framework.com/blog/same-wasm-multi-host.html) |
| 2026-10-02 | [`2026-10-02-signed-exact-ref`](2026-10-02-signed-exact-ref/) | Signed exact-ref `digits-mlp-1.0.0` bit-identical on Browser+Node; tamper fail-closed, Traverse v0.14.0 Spec 138 | `traverse.digits-mlp@1.0.0` | [signed-exact-ref-digits](https://traverse-framework.com/blog/signed-exact-ref-digits.html) |
| 2026-10-09 | [`2026-10-09-agent-mcp-exact-ref`](2026-10-09-agent-mcp-exact-ref/) | Agent MCP tools over signed exact-ref `digits-mlp`; freestyle fails with `digest_mismatch` / `key_untrusted` / `rights_mismatch`; Browser+Node bit-identical, Traverse v0.14.0 Spec 138 | `traverse.digits-mlp@1.0.0` | [agent-mcp-exact-ref](https://traverse-framework.com/blog/agent-mcp-exact-ref.html) |
| 2026-10-16 | [`2026-10-16-catalog-model-execute`](2026-10-16-catalog-model-execute/) | Catalog `model.execute@1.0.0` runs a signed ONNX `mnist-12` package bit-identically on Browser + Node + Native; agent freestyle fails closed, Traverse v0.15.0 | `model/model.execute@1.0.0` | [catalog-model-execute](https://traverse-framework.com/blog/catalog-model-execute.html) |
| 2026-10-23 | [`2026-10-23-agent-mcp`](2026-10-23-agent-mcp/) | Agent talks to the real published `traverse-mcp` 0.15.0 (built from crates.io, Mode A over a digest-verified cache); $2.4M wire cheat denied on Browser + Node + Agent; five MCP freestyle moves get typed refusals; `policy_hash` split found (traverse#1722), Traverse v0.15.0 | `core.authorize@1.2.0` | [agent-mcp-real-server](https://traverse-framework.com/blog/agent-mcp-real-server.html) |
| 2026-10-30 | [`2026-10-30-hash-converges`](2026-10-30-hash-converges/) | Before/after: same `core.authorize` WASM now gives one `policy_hash` on Browser + Node + `traverse-mcp` (RFC 8785 canonical input, #1739); agent syncs live registry with `traverse-mcp sync`; freestyle still fails closed, traverse main 70f3ee7 (unreleased, after v0.15.0) | `core.authorize@1.2.0` | [hash-converges](https://traverse-framework.com/blog/hash-converges.html) |
| 2026-11-06 | [`2026-11-06-product-path-model-execute`](2026-11-06-product-path-model-execute/) | Oct 16 red badge gone: catalog `model.execute@1.0.0` on published BundleEmbedder Browser+Node via `activateMediatedConnector` + `submitAsync`, Traverse v0.16.2 | `model/model.execute@1.0.0` | [product-path-model-execute](https://traverse-framework.com/blog/product-path-model-execute.html) |
| 2026-11-13 | [`2026-11-13-kill-switch`](2026-11-13-kill-switch/) | Kill switch: catalog `model.execute@1.0.0` runaway guest terminated mid-run (deadline 1.5 s, abort ~0.3 s) vs inline running to the end (~4.1 s); host ceilings `host_limit_exceeded`; Spec 045 browser resolver, Deno + Node, Traverse v0.17.0 | `model/model.execute@1.0.0` | [kill-switch](https://traverse-framework.com/blog/kill-switch.html) |
| 2026-11-27 | [`2026-11-27-handwritten-cheque`](2026-11-27-handwritten-cheque/) | Composition: signed digits model reads a handwritten cheque, confidence policy, `core.authorize`, currency format as one governed chain; the misread $25 (model says $19) is held, not deposited; same outcome on Node + Deno + headless Chromium + native traverse-mcp; Traverse v0.17.1 | `model/model.execute@1.0.0`, `classification.outcome-resolve@1.1.0`, `core.authorize@1.2.0`, `formatting.format-currency@1.2.0` | [handwritten-cheque](https://traverse-framework.com/blog/handwritten-cheque.html) |
| 2026-12-04 | [`2026-12-04-one-lifecycle-every-host`](2026-12-04-one-lifecycle-every-host/) | One compatible lifecycle on every host: start, mid-run kill, and a late stale kill give the same instance ids, events and refusal codes on Node, Deno, headless Chromium, native Rust (Production and Development) and .NET 8; 11 of 11 steps identical on 6 host runs; Traverse v0.17.1 | compatible-mode lifecycle (Spec 072 1.1.0), demo-local wrappers, no WASM | Blog coming |
| 2026-12-11 | [`2026-12-11-same-mistake-same-refusal`](2026-12-11-same-mistake-same-refusal/) | Same mistake, same refusal: the same 17 mistakes plus 3 valid controls sent to the same two catalog capabilities (`formatting.format-currency@1.2.0`, `audio.privacy-risk-evaluate@1.1.1`) on 7 Traverse v0.17.1 host runs; 0 of 17 mistakes are refused identically on all 7, 5 cells fail open (all on .NET 8, two of them a `$0.00` receipt for a request with no valid amount), and Node, Deno and Chromium agree on 20 of 20 | `formatting/formatting.format-currency@1.2.0`, `audio/audio.privacy-risk-evaluate@1.1.1` | Blog coming |
| 2026-12-18 | [`2026-12-18-same-model-same-refusal`](2026-12-18-same-model-same-refusal/) | Same model, same refusal: 12 governance, supply-chain, contract and lifecycle mistakes plus 2 valid controls on `model/model.execute@1.0.0` with the signed `traverse.digits-onnx@1.0.0` package across 6 Traverse v0.17.1 hosts; 0 of 84 cells fail open, 68 of 84 exact Spec 138 matches, and bit-identical 56-byte output tensors on all 5 model-capable hosts | `model/model.execute@1.0.0` | Blog coming |
| 2026-12-25 | [`2026-12-25-one-workflow-every-host`](2026-12-25-one-workflow-every-host/) | One workflow, every host: one 4-step composed cheque pipeline (`model.execute`, `outcome-resolve`, `core.authorize`, `format-currency`) with a live `active` / `deprecated` / `revoked` model kill switch across 6 Traverse v0.17.1 hosts; all 5 model-capable hosts return bit-identical 56-byte tensors, and a revoked model makes 0 downstream calls | `model/model.execute@1.0.0`, `classification.outcome-resolve@1.1.0`, `core.authorize@1.2.0`, `formatting.format-currency@1.2.0` | Blog coming |
| 2027-01-01 | [`2027-01-01-live-model-hot-swap`](2027-01-01-live-model-hot-swap/) | Live model hot-swap: upgrade from a deprecated signed Hugging Face model to a signed replacement on 5 Traverse v0.17.1 hosts; 50/50 checks pass, 40/40 routed requests succeed, unsafe upgrades and revoked v1 fail closed | `model/model.execute@1.0.0`, `classification.outcome-resolve@1.1.0` | Blog coming |

## Topic index

Browse by theme / capability id: **[INDEX.md](INDEX.md)**.

## License

Apache-2.0, see [LICENSE](LICENSE). Week folders inherit the root license.
