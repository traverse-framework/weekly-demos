// Shared by Node, Deno and Chromium. Imports ONLY published traverse-embedder-web@0.17.1.
// Runs conformance/refusals.json against BundleEmbedder and returns one RAW record per case.
// hosts/compare.mjs classifies raw records (layer + refused?) the same way for every host.
import { BundleEmbedder, PACKAGE_VERSION } from "traverse-embedder-web";

// The exact input text of a case (input_gen builds the 2 MB case without storing 2 MB in the pack).
export function inputText(c) {
  if (c.input_raw !== undefined) return c.input_raw;
  const g = c.input_gen; return JSON.stringify({ ...g.base, [g.pad_field]: g.pad_char.repeat(g.pad_len) });
}
const trim = (s, n = 300) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

// subscribe() replays history and has no unsubscribe, so each embedder gets ONE listener and each
// case reads only the events published after its own submit started.
const logs = new WeakMap();
function log(embedder) { if (!logs.has(embedder)) { const a = []; embedder.subscribe((e) => a.push(e)); logs.set(embedder, a); } return logs.get(embedder); }
async function submitOnce(embedder, c, value) {
  const all = log(embedder); const from = all.length;
  const o = await embedder.submitAsync(c.target, value);
  await new Promise((r) => setTimeout(r, 0));
  const evs = all.slice(from).filter((e) => e.event_type !== "state_changed");
  const terminal = evs.find((e) => e.event_type === "capability_result" || e.event_type === "error");
  if (o.status === "rejected" || o.error) return { stage: "submit", code: o.error?.code ?? null, message: trim(o.error?.message), output: null, events: evs.map((e) => e.event_type) };
  if (terminal?.event_type === "error") return { stage: "event", code: terminal.data?.error?.code ?? null, message: trim(terminal.data?.error?.message), output: null, events: evs.map((e) => e.event_type) };
  if (terminal?.event_type === "capability_result") return { stage: "completed", code: null, message: null, output: terminal.data?.output ?? null, events: evs.map((e) => e.event_type) };
  return { stage: "unknown", code: o.status, message: null, output: null, events: evs.map((e) => e.event_type) };
}

export async function runPack({ pack, loader, manifestPath, tamperedManifestPath, onCase = () => {} }) {
  let shared = await BundleEmbedder.init({ manifestPath, loader, platform: "web" });
  const results = [];
  for (const c of pack.cases) {
    const t0 = performance.now(); let r;
    const text = inputText(c);
    let value, parsed = true;
    try { value = JSON.parse(text); } catch (e) { parsed = false; r = { stage: "host_parse", code: "host_json_parse_error", message: trim(String(e.message)), output: null, events: [], note: "traverse-embedder-web takes a parsed JsonValue, so the host's own JSON.parse refuses before Traverse sees the call" }; }
    if (parsed) {
      const op = c.op ?? "submit";
      if (op === "after_shutdown") {
        const e = await BundleEmbedder.init({ manifestPath, loader, platform: "web" }); e.shutdown();
        r = await submitOnce(e, c, value);
      } else if (op === "tampered") {
        try { const e = await BundleEmbedder.init({ manifestPath: tamperedManifestPath, loader, platform: "web" }); r = { ...(await submitOnce(e, c, value)), note: "tampered bundle initialized" }; e.shutdown(); }
        catch (e) { const m = String(e?.message ?? e); r = { stage: "init", code: m.split(":")[0], message: trim(m), output: null, events: [], error_class: e?.name ?? null }; }
      } else if (op === "strict_posture") {
        r = { ...(await submitOnce(shared, c, value)), note: "traverse-embedder-web 0.17.1 has no security posture or signature requirement option; this is its strictest (only) mode" };
      } else r = await submitOnce(shared, c, value);
    }
    const rec = { id: c.id, target: c.target, input_bytes: new TextEncoder().encode(text).length, ...r, ms: Math.round((performance.now() - t0) * 10) / 10 };
    results.push(rec); onCase(rec);
  }
  shared.shutdown();
  return { npm: `traverse-embedder-web@${PACKAGE_VERSION}`, platform: "web", results };
}
export const line = (r) => `${r.id} ${String(r.stage).padEnd(10)} ${String(r.code ?? "").padEnd(28)} ${r.output ? JSON.stringify(r.output).slice(0, 70) : (r.message ?? "").slice(0, 70)}`;
