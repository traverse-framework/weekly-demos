# Screenshots

| File | What |
| --- | --- |
| `docs/screenshots/01-hero.png` | The outcome: the $740 cheque deposited, the $25 cheque held because the model read it as $19 (digit images are the real 8x8 model inputs) |
| `docs/screenshots/02-chain-trace.png` | The 4-capability chain with one row per step: capability, result, input and output digests |
| `docs/screenshots/03-cross-host-proof.png` | Same outcome on Node, Deno, headless Chromium and the native traverse-mcp agent host; same WASM bytes; freestyle attempts all blocked |

Rendered from `docs/report.html` (static, built by `node hosts/report.mjs` from `proof/*.json`) with headless Chrome over the DevTools protocol (`node hosts/screenshots.mjs`). The live page at `http://127.0.0.1:8780/` renders the same view from the same proof files and can rerun the chain in the tab.
