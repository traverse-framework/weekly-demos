// Cross-host comparison -> proof/compare.json. Reference host: node. Every other host is diffed
// step by step on: status, error code, instance id, and lifecycle (state_changed) events incl. the
// canonical input.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
export const HOSTS = ["node", "deno", "browser", "native-rust", "native-rust-dev", "dotnet"];
const load = (n) => existsSync(`proof/${n}.json`) ? JSON.parse(readFileSync(`proof/${n}.json`, "utf8")) : null;
const P = Object.fromEntries(HOSTS.filter((h) => load(h)?.steps).map((h) => [h, load(h)]));
const scenario = JSON.parse(readFileSync("scenario.json", "utf8"));
const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v ?? null);
const lifecycleEvents = (s) => (s.events ?? []).filter((e) => e.type === "state_changed");
const errorEvents = (s) => (s.events ?? []).filter((e) => e.type === "error").map((e) => e.code);
const FIELDS = {
  status: (s) => s.status ?? null,
  code: (s) => s.code ?? null,
  instance_id: (s) => s.instance_id ?? null,
  lifecycle_events: (s) => lifecycleEvents(s),
};
const ref = P.node;
const steps = scenario.steps.map((sc) => {
  const per = {};
  const r = ref.steps.find((x) => x.id === sc.id);
  for (const [h, p] of Object.entries(P)) {
    const s = p.steps.find((x) => x.id === sc.id);
    if (!s) { per[h] = { ran: false }; continue; }
    const diffs = Object.keys(FIELDS).filter((f) => stable(FIELDS[f](s)) !== stable(FIELDS[f](r)));
    per[h] = { ran: true, status: s.status, code: s.code ?? null, instance_id: s.instance_id ?? null,
      lifecycle_events: lifecycleEvents(s).map((e) => `${e.state} ${e.instance_id}`), error_events: errorEvents(s),
      matches_node: diffs.length === 0, diffs };
  }
  return { id: sc.id, op: sc.op, says: sc.says, capability: sc.capability ?? sc.target ?? null, per_host: per };
});
const sha = (b) => "sha256:" + createHash("sha256").update(b).digest("hex");
const hostSummary = Object.fromEntries(Object.keys(P).map((h) => {
  const rows = steps.map((s) => s.per_host[h]);
  const mismatched = steps.filter((s) => !s.per_host[h].matches_node).map((s) => ({ id: s.id, diffs: s.per_host[h].diffs }));
  return [h, { host: P[h].host, steps_run: rows.filter((r) => r.ran).length, steps_matching_node: rows.filter((r) => r.matches_node).length, mismatched }];
}));
const lifecycleIds = scenario.steps.map((s) => s.id);
const lifecycleIdentical = Object.fromEntries(Object.keys(P).map((h) => [h, lifecycleIds.every((id) => {
  const d = steps.find((s) => s.id === id).per_host[h]; return d.ran && !d.diffs.some((f) => ["status", "code", "instance_id", "lifecycle_events"].includes(f)); })]));
const out = {
  generated_at: new Date().toISOString(), reference: "node", hosts: Object.keys(P), host_summary: hostSummary,
  lifecycle_steps: lifecycleIds, lifecycle_identical_all_hosts: Object.values(lifecycleIdentical).every(Boolean), lifecycle_identical_per_host: lifecycleIdentical,
  runtime_wasm: sha(readFileSync("bundle/runtime/runtime.wasm")),
  steps,
};
writeFileSync("proof/compare.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ hosts: out.hosts, lifecycle_identical_per_host: lifecycleIdentical, summary: Object.fromEntries(Object.entries(hostSummary).map(([h, s]) => [h, `${s.steps_matching_node}/${scenario.steps.length} match node; diffs: ${s.mismatched.map((m) => `${m.id}[${m.diffs}]`).join(" ") || "none"}`])) }, null, 1));
