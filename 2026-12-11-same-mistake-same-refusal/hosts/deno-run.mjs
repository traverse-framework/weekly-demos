// Deno (V8): same web-core as Node and Chromium. Bundle fetched over HTTP from server.mjs with the
// package's FetchBundleLoader, the way a browser loads it.
import { FetchBundleLoader } from "traverse-embedder-web";
import { runPack, line } from "./web-core.mjs";
const base = Deno.env.get("BASE") ?? "http://127.0.0.1:8782";
const pack = await (await fetch(`${base}/conformance/refusals.json`)).json();
const t0 = performance.now();
const r = await runPack({ pack, loader: new FetchBundleLoader(), manifestPath: `${base}/bundle/app.manifest.json`, tamperedManifestPath: `${base}/bundle-tampered/app.manifest.json` });
const proof = { host: `deno ${Deno.version.deno} (v8 ${Deno.version.v8})`, engine: "V8 WebAssembly (runtime.wasm)", loader: "FetchBundleLoader (HTTP)", wall_ms: Math.round(performance.now() - t0), ...r };
await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2) + "\n");
for (const x of r.results) console.log(line(x));
Deno.exit(0);
