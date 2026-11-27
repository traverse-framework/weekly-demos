// Deno (V8): the package's DEFAULT web Worker path for the model guest, unmodified (the browser path).
// Bundle + fixtures are fetched over HTTP from server.mjs with the package's FetchBundleLoader.
import { FetchBundleLoader } from "traverse-embedder-web";
import { runCheques } from "./cheque-core.mjs";
const base = Deno.env.get("BASE") ?? "http://127.0.0.1:8780";
const read = async (p) => { const r = await fetch(`${base}/${p}`); if (!r.ok) throw new Error(`${p}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
const t0 = performance.now();
const r = await runCheques({ read, loader: new FetchBundleLoader(), manifestPath: `${base}/bundle/app.manifest.json`, platform: "web" });
const proof = { host: `deno ${Deno.version.deno} (v8 ${Deno.version.v8})`, loader: "FetchBundleLoader (HTTP)", model_worker: "package default modelWorker.js (web Worker)", npm: "traverse-embedder-web@0.17.1", wall_ms: Math.round(performance.now() - t0), ...r };
await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2));
for (const c of r.cheques) console.log(c.id, c.written, "->", c.digits.map((d) => `${d.read}@${d.score_millis}:${d.state}`).join(" "), c.amount_read, c.decision, c.rule, c.formatted);
for (const f of r.freestyle) console.log("freestyle", f.failed_closed ? "FAILED CLOSED" : "!!OPEN", f.code, "|", f.label);
Deno.exit(0);
