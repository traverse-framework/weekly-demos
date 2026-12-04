// Shared by Node, Deno and Chromium. Imports ONLY published traverse-embedder-web@0.17.1.
// Runs scenario.json against one BundleEmbedder and returns a normalized per-step record that the
// native Rust and .NET hosts also produce, so hosts/compare.mjs can diff them field by field.
import { BundleEmbedder, PACKAGE_VERSION } from "traverse-embedder-web";

export const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v);

// Normalized event: only the fields every host exposes.
export const normEvent = (e) => e.event_type === "state_changed"
  ? { type: "state_changed", state: e.data?.state ?? null, capability_id: e.data?.capability_id ?? null, instance_id: e.data?.instance_id ?? null, ...(e.data?.input !== undefined ? { input: e.data.input } : {}) }
  : { type: e.event_type, code: e.data?.error?.code ?? null };

export async function runScenario({ scenario, loader, manifestPath, platform = "web", onStep = () => {} }) {
  const embedder = await BundleEmbedder.init({ manifestPath, loader, platform });
  const events = []; embedder.subscribe((e) => events.push(e));
  const ids = {}; const steps = [];
  for (const s of scenario.steps) {
    const from = events.length; const t0 = performance.now();
    let r = {};
    const inst = s.instance === undefined || s.instance === null ? null : ids[s.instance.slice(1)] ?? null;
    if (s.op === "start") {
      const o = embedder.startCompatible(s.capability, JSON.parse(s.input_raw));
      r = { status: o.status, code: o.error?.code ?? null, instance_id: o.instanceId };
      if (o.instanceId) ids[s.id] = o.instanceId;
    } else if (s.op === "stop" || s.op === "kill") {
      const o = s.op === "stop" ? embedder.stopCompatible(s.capability, inst) : embedder.killCompatible(s.capability, inst);
      r = { status: o.status, code: o.error?.code ?? null, instance_id: inst };
    } else if (s.op === "submit") {
      const o = await embedder.submitAsync(s.target, JSON.parse(s.input_raw));
      const terminal = events.slice(from).find((e) => e.event_type === "error");
      r = { status: o.status, code: o.error?.code ?? terminal?.data?.error?.code ?? null };
    }
    const evs = events.slice(from).map(normEvent);
    const step = { id: s.id, op: s.op, ...r, events: evs, ms: Math.round((performance.now() - t0) * 10) / 10 };
    steps.push(step); onStep(step);
  }
  return { npm: `traverse-embedder-web@${PACKAGE_VERSION}`, platform, steps, raw_event_types: events.map((e) => e.event_type) };
}
