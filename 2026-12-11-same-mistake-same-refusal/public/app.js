import { FetchBundleLoader } from "traverse-embedder-web";
import { renderReport, EXTRA_CSS } from "/hosts/render.mjs";
import { runPack } from "/hosts/web-core.mjs";
document.getElementById("extra").textContent = EXTRA_CSS;
const $ = (id) => document.getElementById(id);
const get = async (p) => { const r = await fetch(`${p}?${Date.now()}`); return r.ok ? r.json() : null; };
let pack;
async function show() {
  pack ??= await get("/conformance/refusals.json");
  const compare = await get("/proof/compare.json");
  if (compare) $("report").innerHTML = renderReport({ compare, pack, live: true });
}
async function run() {
  $("status").textContent = "running the 20 cases in this tab...";
  const t0 = performance.now();
  pack ??= await get("/conformance/refusals.json");
  const r = await runPack({ pack, loader: new FetchBundleLoader(), manifestPath: `${location.origin}/bundle/app.manifest.json`, tamperedManifestPath: `${location.origin}/bundle-tampered/app.manifest.json` });
  const proof = { host: `browser ${navigator.userAgent}`, engine: "V8 WebAssembly (runtime.wasm)", loader: "FetchBundleLoader (HTTP)", wall_ms: Math.round(performance.now() - t0), ...r };
  await fetch("/api/browser-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(proof, null, 2) });
  const refused = r.results.filter((x) => x.stage !== "completed").length;
  $("status").textContent = `ran in this tab in ${proof.wall_ms} ms: ${refused} of ${r.results.length} cases stopped before a normal result`;
  document.title = "done";
  await show();
}
$("run").onclick = () => run().catch((e) => { $("status").textContent = `error: ${e}`; });
await show();
if (location.hash === "#auto") run().catch((e) => { $("status").textContent = `error: ${e}`; document.title = "error"; });
