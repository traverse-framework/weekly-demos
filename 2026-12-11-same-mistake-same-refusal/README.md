# 2026-12-11 · Same mistake, same refusal?

**Traverse weekly demo, 2026-12-11 · Traverse v0.17.1 · 7 host runs · real catalog WASM**

![The hero: 0 of 17 mistakes refused identically on all 7 host runs, 5 fail open](docs/screenshots/01-hero.png)

## Why you should care

AI agents make mistakes when they call tools: an extra field, a missing amount, a version that does not exist. If the tool runs anyway, the agent gets a wrong answer that looks right. If the tool refuses, but refuses differently depending on where it runs, the agent cannot learn what it did wrong. **Determinism of refusals is what makes a capability safe to hand to an agent.**

Traverse runs one WASM capability, under one contract, on many hosts. So we asked the obvious question: send the **same 17 mistakes** (plus 3 valid controls) to the **same two catalog capabilities** on every Traverse host. Does every host refuse, and does it refuse the same way?

## The answer (outcome first)

- **0 of 17** mistakes get an identical refusal (same layer, same code) on all 7 host runs.
- **11 of 17** are refused *somewhere* in the stack on every host, sometimes by Traverse, sometimes only by the capability's own WASM, sometimes by a crash.
- **5 cells fail open**, all on .NET 8 (NuGet `TraverseEmbedder 0.17.1`): a missing `amount` and an `amount` sent as a string both come back as a receipt for **`$0.00`**, and two contract-invalid privacy requests come back **`allow`**.
- **20 of 20** cases are identical across Node, Deno and Chromium (one npm package, three engines). The divergence starts when the host changes packages.
- **3 contract rules are enforced by no Traverse host at all** in this run (`maximum`, `minLength`, `enum`): the calls only fail because this particular guest re-checks its input.

That is not the headline we hoped for, and that is the point: the matrix is the acceptance test. Every amber and red cell is in the matrix below and in `docs/report.html`.

![The refusal matrix](docs/screenshots/02-refusal-matrix.png)

## Run it

```
./run.sh
```

Node 22+ is required. Deno, Chrome, Rust 1.95+, the .NET 8 SDK and the `traverse-mcp` 0.17.1 binary are used when present (`hosts/mcp-setup.sh` downloads the binary and checks its sha256). The live page is served at http://127.0.0.1:8782 (`npm start`); a static copy is `docs/report.html`.

## What runs where

| Host run | Package (published, unmodified) | How the capability runs |
| --- | --- | --- |
| Node 24 | npm `traverse-embedder-web@0.17.1` | runtime.wasm on V8, bundle from files |
| Deno 2.9 | npm `traverse-embedder-web@0.17.1` | runtime.wasm on V8, bundle over HTTP |
| Chromium 157 (headless, the live page) | npm `traverse-embedder-web@0.17.1` | runtime.wasm in the tab |
| Native Rust, Production | crates.io `traverse-embedder 0.17.1` | traverse-runtime + wasmtime, `SecurityPosture::Production` |
| Native Rust, Development | same binary | `SecurityPosture::Development` |
| .NET 8 | NuGet `TraverseEmbedder 0.17.1` | runtime.wasm on Wasmtime .NET |
| Agent host | `traverse-mcp-v0.17.1` release binary | Mode A `verified_public`, stdio command envelope |

Capabilities (both real catalog WASM, digest-checked against the catalog): `formatting/formatting.format-currency@1.2.0` and `audio/audio.privacy-risk-evaluate@1.1.1`.

## The refusal conformance pack (reusable)

`conformance/refusals.json` is host-agnostic. Any embedder can run it:

- `capabilities`: the catalog refs and artifact digests the pack targets.
- `cases`: 20 cases. Each has an `id`, a `kind` (`mistake` or `control`), the `target` (`id` or `id@version`), the exact input bytes (`input_raw`, or `input_gen` for the 2 MB case), the contract `rule` it exercises and `expect` (refused or not, the layer, a suggested code).
- `ops`: `submit` (default), `after_shutdown`, `tampered` (the same bundle with 1 bit flipped in one WASM, declared digest unchanged), `strict_posture` (the strictest security posture the host offers).
- `layers`: how to classify an answer: `runtime` (Traverse refused before the guest ran), `guest` (the WASM refused on its own), `host` (the host app's own code refused), `none` (it ran: fails open for a mistake).

To run it on a new host: implement the four ops, write one raw record per case (`stage`, `code`, `message`, `output`), and feed it to `hosts/compare.mjs`, which classifies every host the same way and compares against the contract, not against another host. `conformance/gen-pack.mjs` regenerates the pack.

Contribution candidate (not filed): upstream this as `conformance/refusals/` in traverse-framework/traverse, with the suggested codes turned into one normative cross-host refusal vocabulary, and let registry capabilities ship their own refusal vectors next to their contracts.

## Real vs shimmed

- **Real:** every host uses only published packages, unmodified. runtime.wasm is the `runtime-wasm-v0.17.1` release asset (digest-checked). Catalog WASM is downloaded from the catalog artifact URL and digest-checked. The catalog in `published/catalog.json` holds only the 2 allowlisted entries.
- **Host glue, labeled:** the .NET package has no bundle loader, so `dotnet/Program.cs` builds the runtime.wasm init header per capability (as the package's own tests do), routes `id@version` and unknown ids to a runtime instance, and loads catalog bytes through the package's `InMemoryRegistryCache` digest gate. The agent host (`hosts/mcp-run.mjs`) speaks traverse-mcp's own stdio command envelope, because the binary does not speak MCP JSON-RPC. Its m15 code (`no_reply_after_shutdown`) is written by the demo host: after `shutdown` the server exits and never answers.
- **Not run:** Swift (needs macOS/iOS) and Kotlin (Android library). Not faked.

## Files

`conformance/` the pack · `hosts/` Node, Deno, Chromium (`public/app.js`), MCP runners, compare, render, screenshots · `native/` Rust host · `dotnet/` .NET host · `proof/*.json` raw per-host records and `proof/compare.json` · `docs/report.html` and `docs/screenshots/`.

License: see `LICENSE`.
