# 2026-12-04 · one-lifecycle-every-host

**Kill it on any host. Get the same answer back.**

Every platform team that wraps native code (a camera, a card reader, a scanner screen) writes its own start, stop and kill bookkeeping, and the copies drift apart. Here a checkout scanner session starts, the customer walks away, the app kills it mid-run, and a late retry tries to kill it again. On Node, Deno, headless Chromium, native Rust (two security postures) and .NET, Traverse v0.17.1 hands back the same instance ids, the same lifecycle events and the same refusal codes. Nobody wrote that state machine per platform: it is one Rust module in Traverse, running inside `runtime.wasm` on the web and .NET hosts and compiled natively in the Rust embedder.

![hero](docs/screenshots/01-hero.png)

```bash
./run.sh        # or: npm run demo
```

Node 22+ is required. Deno, Chrome, Rust 1.95+ and the .NET 8 SDK are used when present; each missing one is skipped. Live page: `http://127.0.0.1:8781` (`KEEP_SERVER=1 ./run.sh`, or `npm start`; set `PORT` to use another port). Static report: [`docs/report.html`](docs/report.html).

## What you see

| # | Step | Every host says |
| --- | --- | --- |
| 1 | start `demo.checkout-scanner` with `{ "lane": 3, "customer": "walk-in", "amount_minor": 1250 }` | `started`, id `demo.checkout-scanner-compatible-1`, event input canonicalized to `{"amount_minor":1250,"customer":"walk-in","lane":3}` |
| 2 | start it again while it runs | `compatible_instance_active` |
| 3 | an agent calls it like a plain function (`submit`) | `compatible_lifecycle_required` |
| 4 | **kill it mid-run** | `killed`, event `killed demo.checkout-scanner-compatible-1` |
| 5 | late retry kills the same id | `compatible_instance_not_active`, no event |
| 6 | stop with nothing running | `compatible_instance_not_active` |
| 7, 8 | next customer: start, then stop | id `...-compatible-2` (never reused), `stopped` |
| 9 | input with a lone surrogate | `input_not_canonicalizable`, before any wrapper sees it |
| 10 | start an iOS-only capability here | `platform_not_supported` |
| 11 | an agent invents `demo.force-checkout` | `capability_not_compatible` |

**All 11 steps are identical on all 6 host runs**: status, error code, instance id and lifecycle events, field by field (`proof/compare.json`, `lifecycle_identical_all_hosts: true`).

![lifecycle on every host](docs/screenshots/02-lifecycle-every-host.png)

## What runs

| Host | Package | Engine | Loads the bundle |
| --- | --- | --- | --- |
| Node | npm `traverse-embedder-web@0.17.1` | `runtime.wasm` on V8 | `NodeFsBundleLoader` (`hosts/node-run.mjs`) |
| Deno 2.9 | same npm package | `runtime.wasm` on V8 | `FetchBundleLoader` over HTTP (`hosts/deno-run.mjs`) |
| Chromium | same npm package, in the live page | `runtime.wasm` on V8 | `FetchBundleLoader` (`public/app.js`, `/#auto`) |
| Native Rust, Production and Development posture | crates.io `traverse-embedder 0.17.1` | `traverse-runtime` + wasmtime 48, lifecycle compiled natively | `BundleEmbedder::init` (`native/src/main.rs`) |
| .NET 8 | NuGet `TraverseEmbedder 0.17.1` | `runtime.wasm` on Wasmtime .NET 44 | host builds the bridge init header per capability, like the package's own tests (`dotnet/Program.cs`) |

All web and .NET hosts load the same `runtime.wasm` from release `runtime-wasm-v0.17.1` (`f2b1bebe…306d`, digest-checked). The 11 steps and their input bytes live in [`scenario.json`](scenario.json), read by every host.

## Honest box

- `demo.checkout-scanner` and `demo.ios-haptics` are demo-local **compatible-mode** platform wrappers: platform code that lives in the host app, with its lifecycle owned by Traverse. They carry no WASM and there is no real scanner. "Kill mid-run" means killing a running session; it does not interrupt WASM instructions (the Nov 13 kill-switch demo covers that).
- Native Rust runs the lifecycle module natively, not inside `runtime.wasm`. Same Rust source (`traverse-contracts::compatible_lifecycle`), different packaging.
- .NET needs about 20 lines of `runtime.wasm` setup: the package has no bundle loader, so `dotnet/Program.cs` builds the init header itself and reads codes from the runtime's error text (`code` or `code: detail`, split the way the web embedder splits it).
- Swift and Kotlin were not run: there is no macOS or Android device on this box. The Kotlin package is an Android library.
- Scope: the compatible lifecycle only (start, stop, kill and their refusals).
- No model, no signing keys, no catalog capability. Public data only.

## Inputs

The only downloaded input is `runtime.wasm` from release `runtime-wasm-v0.17.1`; `fetch.sh` fetches it and `hosts/make-bundle.mjs` refuses bytes that differ from the release digest. The demo executes no catalog capability, so it ships no catalog. Rust and .NET build output goes outside the tree.

## Files

```
run.sh                  one command: every host, compare, report, screenshots
scenario.json           the 11 steps and their exact input bytes
fetch.sh                re-download runtime.wasm and rebuild the bundle
hosts/web-core.mjs      shared by Node, Deno, Chromium
hosts/compare.mjs       proof/*.json -> proof/compare.json (field-by-field vs Node)
native/                 Rust host (crates.io traverse-embedder 0.17.1)
dotnet/                 .NET host (NuGet TraverseEmbedder 0.17.1)
proof/                  per-host results + compare.json
docs/report.html        static report; docs/screenshots/*.png
```

## Runtime truth (checked 2026-12-04, 4:10 PM, UTC-6)

Latest release is still **v0.17.1** (GitHub release Nov 15, 9:50 PM UTC-6). npm `traverse-embedder-web` 0.17.1, crates.io `traverse-embedder` / `traverse-runtime` / `traverse-contracts` 0.17.1, NuGet `TraverseEmbedder` 0.17.1, `runtime-wasm-v0.17.1`. Nothing newer has shipped.

License: Apache-2.0 (see `LICENSE`).
