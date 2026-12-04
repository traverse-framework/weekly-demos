import { FetchBundleLoader } from "traverse-embedder-web";
import { renderReport, EXTRA_CSS, ORDER } from "/hosts/render.mjs";
import { runScenario } from "/hosts/web-core.mjs";
document.getElementById("extra").textContent = EXTRA_CSS;
const $ = (id) => document.getElementById(id);
const get = async (p) => { const r = await fetch(`${p}?${Date.now()}`); return r.ok ? r.json() : null; };
async function show() {
  const proofs = {};
  for (const h of ORDER) { const p = await get(`/proof/${h}.json`); if (p?.steps) proofs[h] = p; }
  const compare = await get("/proof/compare.json");
  if (proofs.node && compare) $("report").innerHTML = renderReport({ proofs, compare, live: true });
}
async function run() {
  $("status").textContent = "running the lifecycle in this tab...";
  const t0 = performance.now();
  const scenario = await get("/scenario.json");
  const r = await runScenario({ scenario, loader: new FetchBundleLoader(), manifestPath: `${location.origin}/bundle/app.manifest.json`, platform: "web" });
  const proof = { host: `browser ${navigator.userAgent}`, engine: "V8 WebAssembly (runtime.wasm)", loader: "FetchBundleLoader (HTTP)", wall_ms: Math.round(performance.now() - t0), ...r };
  await fetch("/api/browser-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(proof, null, 2) });
  const k = r.steps.find((s) => s.id === "s04_kill_midrun"); const st = r.steps.find((s) => s.id === "s05_stale_kill");
  $("status").textContent = `ran in this tab in ${proof.wall_ms} ms: kill is ${k.status}, stale kill is ${st.code}`;
  document.title = "done";
  await show();
}
$("run").onclick = () => run().catch((e) => { $("status").textContent = `error: ${e}`; });
await show();
if (location.hash === "#auto") run().catch((e) => { $("status").textContent = `error: ${e}`; document.title = "error"; });
