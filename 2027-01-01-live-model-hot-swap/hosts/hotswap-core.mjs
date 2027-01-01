// Shared hot-swap runner for Node, Deno and Chromium, using published traverse-embedder-web@0.17.1.
import {
  BundleEmbedder,
  ExactModelBrowserHost,
  MODEL_RUNTIME_CONNECTOR,
  MODEL_RUNTIME_CONNECTOR_VERSION,
  exactModelMediatedConnector,
} from "traverse-embedder-web";

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (t) => Uint8Array.from(t.match(/../g), (p) => parseInt(p, 16));
export const stable = (v) =>
  Array.isArray(v) ? "[" + v.map(stable).join(",") + "]"
  : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}"
  : JSON.stringify(v);
export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}
export function decodeLogits(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const logits = Array.from({ length: 10 }, (_, i) => dv.getFloat32(16 + 4 * i, true));
  const m = Math.max(...logits);
  const e = logits.map((x) => Math.exp(x - m));
  const s = e.reduce((a, c) => a + c, 0);
  let label = 0, best = -1;
  e.forEach((x, i) => { if (x / s > best) { best = x / s; label = i; } });
  return { label, score_millis: Math.floor(best * 1000) };
}

export async function runHotSwap({ read, loader, manifestPath = "bundle/app.manifest.json", platform = "local", hostId, hostLabel, onScenario = () => {} }) {
  const bytes = async (p) => new Uint8Array(await read(p));
  const json = async (p) => JSON.parse(new TextDecoder().decode(await bytes(p)));
  const spec = await json("conformance/scenarios.json");
  const models = await json("published/models.json");
  const baseInput = await json("published/input.json");
  const pkgs = models.packages;
  const started = performance.now();

  // Pins are provisioned up front; only v1 is registered at startup.
  const host = new ExactModelBrowserHost(Object.values(pkgs).map((p) => p.pin), {
    trustedPublicKeysHex: [models.trusted_public_key_hex],
    modelUsage: spec.model_usage,
    hostRequiresCommercial: true,
  });

  async function register(name, mutation = null) {
    const p = pkgs[name];
    const t0 = performance.now();
    const manifest = await bytes(p.manifest_path);
    const wasm = await bytes(p.wasm_path);
    const sig = await bytes(p.signature_path);
    if (mutation === "tampered_manifest") {
      // Change one byte inside the JSON; the original signature no longer covers it.
      manifest[manifest.length - 2] ^= 1;
    }
    if (mutation === "tampered_wasm") wasm[wasm.length - 1] ^= 1;
    try {
      await host.registerPackage(manifest, wasm, sig, { policy_ref: "policy:default-wasm-cpu" });
      return { package: name, outcome: "accepted", code: null, reason: null, ms: Math.round(performance.now() - t0) };
    } catch (e) {
      return { package: name, outcome: "rejected", code: e.code ?? "error", reason: e.reason ?? e.code ?? "error", message: String(e.message ?? e).slice(0, 260), ms: Math.round(performance.now() - t0) };
    }
  }

  const initial = await register("v1");
  if (initial.outcome !== "accepted") throw new Error("v1 registration failed: " + JSON.stringify(initial));
  const embedder = await BundleEmbedder.init({ manifestPath, loader, platform });
  const events = [];
  embedder.subscribe((e) => events.push(e));
  embedder.activateMediatedConnector(MODEL_RUNTIME_CONNECTOR, MODEL_RUNTIME_CONNECTOR_VERSION,
    exactModelMediatedConnector(host, { allowedClassifications: ["public"] }));

  async function invoke(capability, input) {
    const from = events.length;
    const outcome = await embedder.submitAsync(capability, input);
    const mine = events.slice(from);
    const terminal = mine.find((e) => e.event_type === "capability_result" || e.event_type === "error");
    return {
      output: terminal?.event_type === "capability_result" ? (terminal.data?.output ?? terminal.data) : null,
      error: (terminal?.event_type === "error" ? (terminal.data?.error ?? terminal.data) : outcome.error) ?? null,
      events: mine.map((e) => e.event_type),
    };
  }

  let current = "v1";
  const results = [];
  for (const sc of spec.scenarios) {
    const t0 = performance.now();
    let registration = null;
    if (sc.action === "deprecate") {
      host.setPackageStatus({ [pkgs.v1.pin.digest]: { status: "deprecated", reason: spec.deprecation.reason } });
    } else if (sc.action === "revoke") {
      host.setPackageStatus({ [pkgs.v1.pin.digest]: { status: "revoked", reason: spec.revocation.reason } });
    } else if (sc.candidate) {
      registration = await register(sc.candidate, sc.action);
      if (registration.outcome === "accepted" && sc.action !== "reregister_revoked") {
        // Promote only a verified candidate that matches the deprecation's replacement metadata.
        const target = spec.deprecation.replacement;
        const pin = pkgs[sc.candidate].pin;
        if (target.model_id === pin.model_id && target.version === pin.version && target.digest === pin.digest) {
          current = spec.deprecation.replacement_package;
        }
      }
    }

    const selected = sc.route === "current" ? current : sc.route;
    const pin = pkgs[selected].pin;
    const sample = models.samples[sc.sample];
    const inputRef = host.io.stageModelInput(unhex(sample.input_frame_hex), 4096);
    const input = { ...baseInput, input_ref: inputRef, model_ref: { model_id: pin.model_id, version: pin.version, digest: "sha256:" + pin.digest } };
    const s1 = await invoke("model.execute", input);
    const ok = s1.output?.status === "ok";
    let frame = null, decoded = null, downstream = null;
    if (ok) {
      frame = host.io.readModelOutput(s1.output.output_ref, input.max_output_bytes);
      decoded = decodeLogits(frame);
      const label = String(decoded.label);
      const s2 = await invoke("classification.outcome-resolve", {
        evidence: { id: "digit-request", compatible: true, score_millis: decoded.score_millis, label },
        candidate: { label, status: "expected" },
        policy: spec.read_policy,
      });
      downstream = {
        status: s2.output && !s2.error ? "ok" : "error",
        state: s2.output?.state ?? null,
        output_sha256: s2.output ? await sha256Hex(stable(s2.output)) : null,
      };
    }
    const evidence = ok ? (s1.output.model_evidence ?? null) : null;
    const rights = ok ? null : (host.modelRightsRecord(pin.digest) ?? null);
    const rec = {
      id: sc.id,
      title: sc.title,
      action: sc.action,
      registration,
      selected,
      active_route: current,
      status: ok ? "ok" : "error",
      model_version: evidence?.version ?? null,
      model_digest: evidence?.digest ?? null,
      package_status: evidence?.status ?? rights?.status ?? null,
      status_reason: evidence?.status_reason ?? rights?.status_reason ?? null,
      license_id: evidence?.rights?.license_id ?? null,
      tensor_bytes: frame ? frame.length : 0,
      tensor_sha256: frame ? await sha256Hex(frame) : null,
      tensor_hex: frame ? hex(frame) : null,
      digit: decoded?.label ?? null,
      score_millis: decoded?.score_millis ?? null,
      error_code: ok ? null : (s1.output?.error?.code ?? s1.error?.code ?? s1.output?.reason ?? "error"),
      error_reason: ok ? null : (s1.output?.reason ?? s1.output?.error?.reason ?? s1.error?.reason ?? s1.error?.code ?? "error"),
      downstream_invocations: downstream ? 1 : 0,
      downstream,
      runtime_events: s1.events,
      ms: Math.round(performance.now() - t0),
    };
    results.push(rec);
    onScenario(rec);
  }
  host.shutdown?.();
  return {
    host_id: hostId, host: hostLabel, sdk: "traverse-embedder-web@0.17.1", platform,
    execution_path: "BundleEmbedder -> model.execute@1.0.0 -> mediated model runtime",
    host_instances: 1, generated_at: new Date().toISOString(), initial_registration: initial,
    total_ms: Math.round(performance.now() - started), scenarios: results,
  };
}
