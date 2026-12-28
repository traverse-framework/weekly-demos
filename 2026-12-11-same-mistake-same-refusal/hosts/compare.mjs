// Classifies every host's RAW records the same way and compares them with the CONTRACT expectation
// in conformance/refusals.json (the reference is the contract, not any one host).
// Writes proof/compare.json. Layers: runtime | guest | crash | host | none | missing.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
export const HOSTS = [
  ["node", "Node", "npm traverse-embedder-web 0.17.1"],
  ["deno", "Deno", "npm traverse-embedder-web 0.17.1"],
  ["browser", "Chromium (headless, live page)", "npm traverse-embedder-web 0.17.1"],
  ["native-rust", "Native Rust, Production", "crates.io traverse-embedder 0.17.1"],
  ["native-rust-dev", "Native Rust, Development", "crates.io traverse-embedder 0.17.1"],
  ["dotnet", ".NET 8", "NuGet TraverseEmbedder 0.17.1"],
  ["agent-mcp", "Agent host: traverse-mcp", "release binary traverse-mcp 0.17.1"],
];
const pack = JSON.parse(readFileSync("conformance/refusals.json", "utf8"));
const proofs = Object.fromEntries(HOSTS.filter(([k]) => existsSync(`proof/${k}.json`)).map(([k]) => [k, JSON.parse(readFileSync(`proof/${k}.json`, "utf8"))]));
const guestRefusal = Object.fromEntries(pack.capabilities.filter((c) => c.guest_refusal_output).map((c) => [c.id, c.guest_refusal_output]));
const subset = (o, s) => o && typeof o === "object" && Object.entries(s).every(([k, v]) => JSON.stringify(o[k]) === JSON.stringify(v));
const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v);
const CRASH = /Exited with i32 exit status|wasm backtrace|wasm trap|all fuel consumed/i;

export function layerOf(rec, c) {
  if (!rec) return "missing";
  if (rec.stage === "host_parse") return "host";
  if (["init", "submit", "event"].includes(rec.stage)) return CRASH.test(rec.message ?? "") || rec.code === "wasm_trap" ? "crash" : "runtime";
  if (rec.stage === "completed") { const g = guestRefusal[c.target.split("@")[0]]; return g && subset(rec.output, g) ? "guest" : "none"; }
  return "unknown";
}
function statusOf(c, layer, rec) {
  if (layer === "missing") return "missing";
  if (c.kind === "control") {
    if (layer !== "none") return "over";            // refused a valid call
    const want = c.expect.output, sub = c.expect.output_subset;
    return (want && stable(rec.output) === stable(want)) || (sub && subset(rec.output, sub)) ? "pass" : "wrong";
  }
  if (layer === "runtime") return "pass";
  if (layer === "none") return c.op === "strict_posture" && rec.note ? "noposture" : "open";
  return layer; // guest | crash | host | unknown
}
const cases = pack.cases.map((c) => {
  const cells = {};
  for (const [k] of HOSTS) {
    if (!proofs[k]) continue;
    const rec = proofs[k].results?.find((r) => r.id === c.id);
    const layer = layerOf(rec, c);
    cells[k] = { layer, status: statusOf(c, layer, rec), stage: rec?.stage ?? null, code: rec?.code ?? null, message: rec?.message ?? null, output: rec?.output ?? null, note: rec?.note ?? null, warnings: rec?.warnings ?? undefined, events: rec?.events ?? [], ms: rec?.ms ?? null };
  }
  const vals = Object.values(cells);
  const sig = (x) => `${x.layer}|${x.code ?? ""}|${x.layer === "none" || x.layer === "guest" ? stable(x.output) : ""}`;
  const identical = vals.length > 0 && vals.every((x) => sig(x) === sig(vals[0]));
  const webTrio = ["node", "deno", "browser"].filter((k) => cells[k]);
  const groups = {}; for (const [k, x] of Object.entries(cells)) (groups[sig(x)] ??= []).push(k);
  const [bigSig, bigHosts] = Object.entries(groups).sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
  return {
    id: c.id, kind: c.kind, title: c.title, rule: c.rule, target: c.target, expect: c.expect,
    cells,
    row: {
      identical,
      same_layer: vals.every((x) => x.layer === vals[0].layer),
      refused_everywhere: c.kind === "mistake" && vals.every((x) => ["runtime", "guest", "crash", "host"].includes(x.layer)),
      refused_before_guest_everywhere: c.kind === "mistake" && vals.every((x) => x.layer === "runtime"),
      fails_open: Object.entries(cells).filter(([, x]) => x.status === "open").map(([k]) => k),
      agree_with_contract: Object.entries(cells).filter(([, x]) => x.status === "pass").map(([k]) => k),
      codes: [...new Set(vals.map((x) => x.code ?? (x.layer === "none" ? "(ran)" : x.layer === "guest" ? "(guest refusal)" : "-")))],
      largest_agreeing_group: { answer: bigSig, hosts: bigHosts, outliers: Object.keys(cells).filter((k) => !bigHosts.includes(k)) },
      web_trio_identical: webTrio.length === 3 && webTrio.every((k) => sig(cells[k]) === sig(cells.node)),
    },
  };
});
const mistakes = cases.filter((c) => c.kind === "mistake"), controls = cases.filter((c) => c.kind === "control");
const hostKeys = HOSTS.map(([k]) => k).filter((k) => proofs[k]);
const cellsOf = (st) => mistakes.flatMap((c) => Object.entries(c.cells).filter(([, x]) => x.status === st).map(([k]) => ({ case: c.id, host: k, title: c.title, output: c.cells[k].output })));
const perHost = Object.fromEntries(hostKeys.map((k) => [k, {
  mistakes_refused_before_guest: mistakes.filter((c) => c.cells[k]?.status === "pass").length,
  mistakes_refused_by_guest_only: mistakes.filter((c) => c.cells[k]?.layer === "guest").length,
  mistakes_crash: mistakes.filter((c) => c.cells[k]?.layer === "crash").length,
  mistakes_host_only: mistakes.filter((c) => c.cells[k]?.layer === "host").length,
  mistakes_fail_open: mistakes.filter((c) => c.cells[k]?.status === "open").length,
  mistakes_no_posture: mistakes.filter((c) => c.cells[k]?.status === "noposture").length,
  controls_pass: controls.filter((c) => c.cells[k]?.status === "pass").length,
  controls_over_refused: controls.filter((c) => c.cells[k]?.status === "over").length,
}]));
const summary = {
  mistakes: mistakes.length, controls: controls.length, host_runs: hostKeys.length, hosts: hostKeys,
  identical_all_hosts: mistakes.filter((c) => c.row.identical).map((c) => c.id),
  refused_everywhere_any_layer: mistakes.filter((c) => c.row.refused_everywhere).map((c) => c.id),
  refused_before_guest_everywhere: mistakes.filter((c) => c.row.refused_before_guest_everywhere).map((c) => c.id),
  same_layer_all_hosts: mistakes.filter((c) => c.row.same_layer).map((c) => c.id),
  agree_on_all_but_one: mistakes.filter((c) => c.row.largest_agreeing_group.hosts.length === hostKeys.length - 1).map((c) => ({ case: c.id, outlier: c.row.largest_agreeing_group.outliers[0], answer: c.row.largest_agreeing_group.answer })),
  web_trio_identical: cases.filter((c) => c.row.web_trio_identical).map((c) => c.id),
  fails_open_cells: cellsOf("open"), no_posture_cells: cellsOf("noposture"),
  guest_only_cells: mistakes.flatMap((c) => Object.entries(c.cells).filter(([, x]) => x.layer === "guest").map(([k]) => ({ case: c.id, host: k }))),
  per_host: perHost,
};
const fo = summary.fails_open_cells;
summary.headline = `${summary.identical_all_hosts.length} of ${mistakes.length} mistakes are refused identically on all ${hostKeys.length} host runs. ${summary.refused_everywhere_any_layer.length} of ${mistakes.length} are refused somewhere in the stack on every host. ${fo.length} cells fail open.`;
const compare = { reference: "contract expectation (conformance/refusals.json)", pack: `${pack.pack}@${pack.pack_version}`, traverse_version: pack.traverse_version, hosts: HOSTS.filter(([k]) => proofs[k]).map(([key, label, pkg]) => ({ key, label, package: pkg, host: proofs[key].host })), summary, cases };
writeFileSync("proof/compare.json", JSON.stringify(compare, null, 2) + "\n");
console.log(summary.headline);
console.log("identical on all:", summary.identical_all_hosts.join(" ") || "none", "| web trio identical:", summary.web_trio_identical.length + "/" + cases.length);
for (const [k, v] of Object.entries(perHost)) console.log(k.padEnd(16), JSON.stringify(v));
for (const c of fo) console.log("FAILS OPEN", c.case, c.host, JSON.stringify(c.output));
