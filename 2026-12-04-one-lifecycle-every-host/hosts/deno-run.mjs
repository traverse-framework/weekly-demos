// Deno (V8): same web-core as Node and Chromium. Bundle fetched over HTTP from server.mjs with the
// package's FetchBundleLoader, the way a browser loads it.
import { FetchBundleLoader } from "traverse-embedder-web";
import { runScenario } from "./web-core.mjs";
const base = Deno.env.get("BASE") ?? "http://127.0.0.1:8781";
const scenario = await (await fetch(`${base}/scenario.json`)).json();
const t0 = performance.now();
const r = await runScenario({ scenario, loader: new FetchBundleLoader(), manifestPath: `${base}/bundle/app.manifest.json`, platform: "web" });
const proof = { host: `deno ${Deno.version.deno} (v8 ${Deno.version.v8})`, engine: "V8 WebAssembly (runtime.wasm)", loader: "FetchBundleLoader (HTTP)", wall_ms: Math.round(performance.now() - t0), ...r };
await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2) + "\n");
for (const s of r.steps) console.log(s.id.padEnd(26), s.status, s.code ?? "", s.instance_id ?? "", s.events.map((e) => e.state ?? e.code ?? e.type).join(","));
Deno.exit(0);
