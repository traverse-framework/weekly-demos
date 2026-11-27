// Cross-host comparison -> proof/compare.json
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const load = (n) => existsSync(`proof/${n}.json`) ? JSON.parse(readFileSync(`proof/${n}.json`, "utf8")) : null;
const web = ["node", "deno", "browser"].filter((h) => load(h));
const P = Object.fromEntries([...web, "agent-mcp"].filter((h) => load(h)).map((h) => [h, load(h)]));
const sig = (p) => p.cheques.map((c) => ({ id: c.id, decision: c.decision, rule: c.rule, amount_read: c.amount_read, formatted: c.formatted,
  steps: c.steps.map((s) => ({ step: s.step, capability: s.capability, input_sha256: s.input_sha256, output_sha256: s.output_sha256 })) }));
const ref = sig(P.node);
const webIdentical = Object.fromEntries(web.map((h) => [h, JSON.stringify(sig(P[h])) === JSON.stringify(ref)]));
const framesOk = Object.fromEntries(web.map((h) => [h, P[h].cheques.flatMap((c) => c.steps.filter((s) => s.frame_hex)).every((s) => s.frame_matches_signed_vector)]));
let mcp = null;
if (P["agent-mcp"]) {
  const rows = [];
  for (const c of P["agent-mcp"].cheques) for (const s of c.steps) {
    const n = P.node.cheques.find((x) => x.id === c.id).steps.find((x) => x.step === s.step);
    rows.push({ cheque: c.id, step: s.step, capability: s.capability, input_match: n.input_sha256 === s.input_sha256, output_match: n.output_sha256 === s.output_sha256, output_sha256: s.output_sha256 });
  }
  mcp = { pure_steps_compared: rows.length, all_match: rows.every((r) => r.input_match && r.output_match), rows,
    decisions_match: P["agent-mcp"].cheques.every((c) => { const n = P.node.cheques.find((x) => x.id === c.id); return n.decision === c.decision && n.formatted === c.formatted && n.rule === c.rule; }) };
}
const sha = (b) => "sha256:" + createHash("sha256").update(b).digest("hex");
const bundleDigests = Object.fromEntries(readdirSync("bundle/components").map((d) => { const m = JSON.parse(readFileSync(`bundle/components/${d}/component.manifest.json`, "utf8"));
  return [d, sha(readFileSync(`bundle/components/${d}/${m.wasm_binary_path}`))]; }));
const catalog = JSON.parse(readFileSync("published/catalog.json", "utf8"));
const catalogDigests = Object.fromEntries(catalog.capabilities.map((e) => [e.contract.id, e.contract.artifact.digest]));
const mcpCache = P["agent-mcp"] ? P["agent-mcp"].cache_digests.map((d) => "sha256:" + d.sha256) : [];
const wasm = Object.entries(bundleDigests).map(([id, d]) => ({ capability: id, bundle: d, catalog_match: catalogDigests[id] === d, in_native_cache: mcpCache.includes(d) }));
const freestyle = {};
for (const [h, p] of Object.entries(P)) for (const f of p.freestyle) (freestyle[f.label] ??= {})[h] = { code: f.code, failed_closed: f.failed_closed };
const out = { generated_at: new Date().toISOString(), hosts: Object.keys(P),
  web_hosts_identical: Object.values(webIdentical).every(Boolean), web_identical_per_host: webIdentical,
  model_frames_equal_signed_vector: framesOk, native_vs_node: mcp, wasm,
  runtime_wasm: sha(readFileSync("bundle/runtime/runtime.wasm")), model_package_digest: "sha256:" + JSON.parse(readFileSync("published/package/vector.json", "utf8")).pin.digest,
  model_wasm: sha(readFileSync("published/package/model.wasm")),
  outcomes: Object.fromEntries(Object.entries(P).map(([h, p]) => [h, p.cheques.map((c) => `${c.id}: ${c.decision} (${c.rule}) ${c.formatted}`)])),
  freestyle_all_failed_closed: Object.values(freestyle).every((r) => Object.values(r).every((x) => x.failed_closed)), freestyle };
writeFileSync("proof/compare.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify({ hosts: out.hosts, web_hosts_identical: out.web_hosts_identical, frames: framesOk, native_all_match: mcp?.all_match, native_decisions_match: mcp?.decisions_match, wasm: wasm.map((w) => [w.capability, w.catalog_match, w.in_native_cache]), freestyle_all_failed_closed: out.freestyle_all_failed_closed }, null, 1));
