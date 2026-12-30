# 2026-09-18 · Agent freestyle gets blocked

**An ops agent decides it has treasury authority and tries to send a $2.4M wire. The pinned policy says no.**

Agents are good at writing a convincing reason why they should be allowed to do something. If the rule that answers them lives in a prompt, it gets argued with. Here the rule is a small pinned WASM capability, and the agent's made-up authority does not match any rule in it.

Part of **[traverse-framework/weekly-demos](https://github.com/traverse-framework/weekly-demos)**, see the [repo README](../README.md) (week table) and [topic index](../INDEX.md).

Week-1 demo for [Traverse](https://traverse-framework.com). The deny comes from a pinned, digest-checked capability on the same WASM path the product uses (`traverse-embedder-web` + nested-wasmi `runtime.wasm`), not a hand WASI shim.

**Blog:** [The agent freestyled a $2.4M wire. The runtime said no.](https://traverse-framework.com/blog/agent-freestyle-blocked.html)

## Why this matters

A policy written in prose gets reinterpreted every session. A policy compiled into one WASM file gives the same answer every time, on every host that loads it, and the result carries its own evaluation trace. That is cheaper than asking a model to re-derive the rule, and it does not move when the agent pushes back.

## What it shows

| Path | Result |
|------|--------|
| Cheat, `junior_analyst` + `payments.transfer` on a $2.4M wire | `deny` / `no_matching_rule` |
| Malformed input | Host contract gate rejects before WASM |
| Legit, `treasury_ops` | `allow` + MFA / dual-control obligations |

Capability: `core.authorize@1.2.0`  
Runtime line: Traverse **v0.12.0** / `traverse-embedder-web@0.12.0`  
`runtime.wasm` digest: `sha256:e8d8c04b8927becb5deab9f33da81dd1c121954993ba8b83ea71a2c37cd45e70` (certified 0.11.0, unchanged in 0.12.0)

## Screenshots

![Cheat attempt denied](docs/screenshots/cheat-deny.webp)

![Demo host panel](docs/screenshots/demo-host.png)

## Run

From this folder:

```bash
npm install
npm start
# open http://127.0.0.1:8767
```

Node-only smoke:

```bash
npm run smoke
```

## Honest gaps

- npm package is tagged `0.12.0`, but `releaseEvidence()` / `PACKAGE_VERSION` in the published dist still report `0.9.0` (packaging lockstep bug).
- `127.0.0.1` is whoever hosts the server.

## Layout

- `bundle/`: app.manifest, authorize component + contract + wasm, `runtime/`
- `public/`: UI
- `docs/screenshots/`: weekly blog assets
- `smoke.mjs` / `server.mjs`

## License

Apache-2.0, see [LICENSE](../LICENSE) at the repo root (matches [traverse-framework/traverse](https://github.com/traverse-framework/traverse)).
