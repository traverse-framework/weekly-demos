import { FetchBundleLoader } from "traverse-embedder-web";
import { renderReport, EXTRA_CSS } from "/hosts/render.mjs";
import { runCheques } from "/hosts/cheque-core.mjs";
document.getElementById("extra").textContent = EXTRA_CSS;
const $ = (id) => document.getElementById(id);
const get = async (p) => { const r = await fetch(`${p}?${Date.now()}`); return r.ok ? r.json() : null; };
async function show() {
  const proofs = {};
  for (const h of ["node", "deno", "browser", "agent-mcp"]) { const p = await get(`/proof/${h}.json`); if (p) proofs[h] = p; }
  const compare = await get("/proof/compare.json"); const vector = await get("/published/package/vector.json");
  if (proofs.node && compare) $("report").innerHTML = renderReport({ proofs, compare, vector, live: true });
}
async function run() {
  $("status").textContent = "running the chain in this tab...";
  const t0 = performance.now();
  const read = async (p) => new Uint8Array(await (await fetch(`/${p}`)).arrayBuffer());
  const r = await runCheques({ read, loader: new FetchBundleLoader(), manifestPath: `${location.origin}/bundle/app.manifest.json`, platform: "web" });
  const proof = { host: `browser ${navigator.userAgent}`, loader: "FetchBundleLoader (HTTP)", model_worker: "package default modelWorker.js (web Worker)", npm: "traverse-embedder-web@0.17.1", wall_ms: Math.round(performance.now() - t0), ...r };
  await fetch("/api/browser-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(proof) });
  $("status").textContent = `ran in this tab in ${proof.wall_ms} ms: ${r.cheques.map((c) => `${c.id} ${c.decision}`).join(", ")}`;
  document.title = "done";
  await show();
}
$("run").onclick = () => run().catch((e) => { $("status").textContent = `error: ${e}`; });
await show();
if (location.hash === "#auto") run().catch((e) => { $("status").textContent = `error: ${e}`; document.title = "error"; });
