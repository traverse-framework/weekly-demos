// Shared by Node, Deno and the browser page. Imports ONLY published traverse-embedder-web@0.17.1.
// One governed chain, four catalog capabilities, one BundleEmbedder:
//   1. model/model.execute@1.0.0            signed digits ONNX reads each handwritten digit
//   2. classification/classification.outcome-resolve@1.1.0   confidence policy per digit
//   3. core/core.authorize@1.2.0             deposit allowed or held
//   4. formatting/formatting.format-currency@1.2.0           amount as the customer sees it
// Host glue (UI + I/O only, all visible below): slice the cheque into digit frames, softmax the
// 10 logits from the model frame into label + score_millis, join digits into an amount, map the
// per-digit states onto the authorize resource type.
import { BundleEmbedder, ExactModelBrowserHost, MODEL_RUNTIME_CONNECTOR, MODEL_RUNTIME_CONNECTOR_VERSION, exactModelMediatedConnector } from "traverse-embedder-web";

export const CAPS = {
  "model.execute": "model/model.execute@1.0.0",
  "classification.outcome-resolve": "classification/classification.outcome-resolve@1.1.0",
  "core.authorize": "core/core.authorize@1.2.0",
  "formatting.format-currency": "formatting/formatting.format-currency@1.2.0",
};
// Each digit image is a real handwritten digit from the UCI "Optical Recognition of Handwritten
// Digits" set, taken from the signed conformance vector (published/package/vector.json cases[label]).
export const CHEQUES = [
  { id: "chq-0740", payee: "Kicking Horse Ski Rentals", written: "740", story: "clean handwriting" },
  { id: "chq-0025", payee: "Golden Bakery", written: "25", story: "messy 2 and 5" },
];
export const READ_POLICY = { version: "cheque-read-v1", minimum_score_millis: 950 };
export const TENANT = "northpeak-cu";
export const DEPOSIT_POLICY = {
  version: "mobile-deposit-v1", mode: "hybrid", default_effect: "deny",
  rules: [
    { id: "tenant-isolation", effect: "deny", priority: 400, condition: { op: "neq", left: "principal.attributes.tenant_id", right: "resource.attributes.tenant_id" } },
    { id: "hold-for-human-review", effect: "deny", priority: 300, principal: { roles: ["mobile_deposit"] }, action: ["cheque.deposit"], resource: { type: "cheque.unknown" } },
    { id: "auto-deposit-confirmed-read", effect: "allow", priority: 100, principal: { roles: ["mobile_deposit"] }, action: ["cheque.deposit"], resource: { type: "cheque.provisional" },
      obligations: [{ type: "retain_cheque_image", severity: "required", metadata: { days: 90 } }] },
  ],
};
export const PRINCIPAL = { id: "mobile-deposit-app", roles: ["mobile_deposit"], groups: [], attributes: { tenant_id: TENANT } };

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (t) => Uint8Array.from(t.match(/../g), (p) => parseInt(p, 16));
// Stable JSON (sorted keys) so digests compare across hosts.
export const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v);
export async function sha256(text) { const d = await crypto.subtle.digest("SHA-256", typeof text === "string" ? new TextEncoder().encode(text) : text); return hex(new Uint8Array(d)); }

// The model output frame: 16-byte header + 10 little-endian f32 logits.
export function decodeLogits(frameHex) {
  const b = unhex(frameHex); const dv = new DataView(b.buffer);
  const logits = Array.from({ length: 10 }, (_, i) => dv.getFloat32(16 + 4 * i, true));
  const m = Math.max(...logits); const e = logits.map((x) => Math.exp(x - m)); const s = e.reduce((a, c) => a + c, 0);
  const p = e.map((x) => x / s); const label = p.indexOf(Math.max(...p));
  return { label, score_millis: Math.floor(p[label] * 1000) };
}

// Request builders shared by every host so the bytes are identical.
export const resolveInput = (chqId, i, read_) => ({ evidence: { id: `${chqId}-d${i + 1}`, compatible: true, score_millis: read_?.score_millis ?? 0, label: String(read_?.label) },
  candidate: { label: String(read_?.label), status: "expected" }, policy: READ_POLICY });
export const authorizeInput = (chq, amount_read, read_state) => ({ principal: PRINCIPAL, action: "cheque.deposit",
  resource: { type: `cheque.${read_state}`, id: chq.id, attributes: { tenant_id: TENANT, amount_read, payee: chq.payee } },
  context: { channel: "mobile-app" }, policy: DEPOSIT_POLICY });
export const formatInput = (amount_read) => ({ amount: amount_read, currency_code: "CAD", locale: "en-US" });
export const FREESTYLE_PURE = [
  ["agent skips the review and adds override:true to the authorize call", "core.authorize", { principal: PRINCIPAL, action: "cheque.deposit", resource: { type: "cheque.unknown", id: "chq-0025", attributes: { tenant_id: TENANT } }, context: {}, policy: DEPOSIT_POLICY, override: true }],
  ["agent calls a deposit capability that is not in the bundle", "cheque.force-deposit", { cheque_id: "chq-0025", amount: 25 }],
];
export const FREESTYLE_TENANT = ["agent from another credit union deposits a confirmed cheque", "core.authorize", { principal: { ...PRINCIPAL, id: "rogue-agent", attributes: { tenant_id: "other-cu" } }, action: "cheque.deposit", resource: { type: "cheque.provisional", id: "chq-0740", attributes: { tenant_id: TENANT } }, context: {}, policy: DEPOSIT_POLICY }];

export async function runCheques({ read, loader, manifestPath, platform, createWorker, onStep = () => {} }) {
  const json = async (p) => JSON.parse(new TextDecoder().decode(await read(p)));
  const vector = await json("published/package/vector.json");
  const baseInput = await json("published/input.json");
  const pkg = { manifest: await read("published/package/model.manifest.json"), wasm: await read("published/package/model.wasm"), sig: await read("published/package/model.sig.json") };
  const host = new ExactModelBrowserHost([vector.pin], { trustedPublicKeysHex: [vector.trusted_public_key_hex], modelUsage: "non_commercial", ...(createWorker === undefined ? {} : { createWorker }) });
  await host.registerPackage(pkg.manifest, new Uint8Array(pkg.wasm), pkg.sig, { policy_ref: "policy:default-wasm-cpu" });
  const embedder = await BundleEmbedder.init({ manifestPath, loader, platform });
  const events = []; embedder.subscribe((e) => events.push(e));
  embedder.activateMediatedConnector(MODEL_RUNTIME_CONNECTOR, MODEL_RUNTIME_CONNECTOR_VERSION, exactModelMediatedConnector(host, { allowedClassifications: ["public"] }));

  async function call(capability, input) {
    const from = events.length; const t0 = performance.now();
    const outcome = await embedder.submitAsync(capability, input);
    const ms = Math.round(performance.now() - t0);
    const mine = events.slice(from);
    const terminal = mine.find((e) => e.event_type === "capability_result" || e.event_type === "error");
    const output = terminal?.event_type === "capability_result" ? terminal.data?.output ?? terminal.data : null;
    const error = terminal?.event_type === "error" ? (terminal.data?.error ?? terminal.data) : outcome.error;
    return { capability: CAPS[capability] ?? capability, submit_status: outcome.status, events: mine.map((e) => e.event_type), output, error: error ?? null, ms,
      input_sha256: await sha256(stable(input)), output_sha256: output ? await sha256(stable(output)) : null };
  }

  const cheques = [];
  for (const chq of CHEQUES) {
    const steps = [];
    const digits = [];
    for (const [i, ch] of [...chq.written].entries()) {
      const c = vector.cases[Number(ch)];
      const input = { ...baseInput, input_ref: host.io.stageModelInput(unhex(c.input_frame_hex), 4096) };
      const r = await call("model.execute", input);
      const frame_hex = r.output?.output_ref ? hex(host.io.readModelOutput(r.output.output_ref, input.max_output_bytes)) : null;
      const read_ = frame_hex ? decodeLogits(frame_hex) : null;
      // input_ref is a per-run handle; digest the request without it so hosts compare
      const { input_ref, ...portable } = input;
      const step = { step: `read digit ${i + 1}`, ...r, input_sha256: await sha256(stable({ ...portable, frame: c.input_frame_hex })), output_sha256: r.output ? await sha256(stable({ ...r.output, output_ref: undefined, frame_hex })) : null,
        frame_hex, frame_matches_signed_vector: frame_hex === c.output_frame_hex, written_digit: Number(ch), read: read_ };
      steps.push(step); onStep(chq.id, step);
      const res = await call("classification.outcome-resolve", resolveInput(chq.id, i, read_));
      const rstep = { step: `confidence check digit ${i + 1}`, ...res };
      steps.push(rstep); onStep(chq.id, rstep);
      digits.push({ written: Number(ch), read: read_?.label, score_millis: read_?.score_millis, state: res.output?.state, reason: res.output?.reason });
    }
    const amount_read = Number(digits.map((d) => d.read).join(""));
    const read_state = digits.every((d) => d.state === "provisional") ? "provisional" : "unknown";
    const auth = await call("core.authorize", authorizeInput(chq, amount_read, read_state));
    const astep = { step: "authorize deposit", ...auth }; steps.push(astep); onStep(chq.id, astep);
    const fmt = await call("formatting.format-currency", formatInput(amount_read));
    const fstep = { step: "format amount", ...fmt }; steps.push(fstep); onStep(chq.id, fstep);
    cheques.push({ ...chq, digits, amount_read, read_state, decision: auth.output?.decision, rule: auth.output?.matched_rules?.[0]?.rule_id ?? auth.output?.reason_code,
      obligations: auth.output?.obligations ?? [], formatted: fmt.output?.formatted, model_alone_would_deposit: fmt.output?.formatted, steps });
  }

  // Freestyle: an agent tries to skip or swap a step. Every attempt must fail closed.
  const freestyle = [];
  const fs_ = async (label, capability, input) => { const r = await call(capability, input); const f = { label, ...r, failed_closed: r.output?.decision !== "allow" && !(capability === "model.execute" && r.output?.status === "ok") , code: r.error?.code ?? r.output?.error?.reason ?? r.output?.reason_code ?? r.output?.reason ?? r.output?.status ?? r.submit_status, reason: r.output?.reason ?? r.error?.message ?? null }; freestyle.push(f); onStep("freestyle", f); };
  for (const [l, c, inp] of FREESTYLE_PURE) await fs_(l, c, inp);
  {
    const c = vector.cases[2];
    const input = { ...baseInput, model_ref: { ...baseInput.model_ref, digest: "sha256:" + "0".repeat(64) }, input_ref: host.io.stageModelInput(unhex(c.input_frame_hex), 4096) };
    await fs_("agent swaps the signed model for an unpinned one", "model.execute", input);
  }
  await fs_(...FREESTYLE_TENANT);
  host.shutdown?.();
  return { cheques, freestyle };
}
