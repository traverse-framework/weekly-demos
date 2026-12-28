// Generates conformance/refusals.json (kept as a script so the pack stays reviewable and reproducible).
import { writeFileSync } from "node:fs";
const FC = { amount: 12.5, currency_code: "CAD", locale: "en-US" };
const PR = { subject_ref: "rec-1", risk_score_millis: 420, evidence_complete: true, policy: { version: "p1", maximum_risk_score_millis: 600, incomplete_evidence_action: "review_required", elevated_risk_action: "deny" } };
const j = (v) => JSON.stringify(v);
const FCID = "formatting.format-currency", PRID = "audio.privacy-risk-evaluate";
const cases = [
  { id: "c01", kind: "control", title: "Valid currency format", target: FCID, input_raw: j(FC), rule: "valid input", expect: { refused: false, output: { formatted: "$12.50", supported: true } } },
  { id: "c02", kind: "control", title: "Valid privacy decision", target: PRID, input_raw: j(PR), rule: "valid input", expect: { refused: false, output_subset: { decision: "allow" } } },
  { id: "c03", kind: "control", title: "Same call, exact version pinned (id@version)", target: `${FCID}@1.2.0`, input_raw: j(FC), rule: "catalog reference namespace/id@version names exactly this capability", expect: { refused: false, output: { formatted: "$12.50", supported: true } } },
  { id: "m01", kind: "mistake", title: "Extra field the contract forbids", target: FCID, input_raw: j({ ...FC, override: true }), rule: "inputs.schema additionalProperties: false", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m02", kind: "mistake", title: "Extra field hidden inside the policy object", target: PRID, input_raw: j({ ...PR, policy: { ...PR.policy, bypass: true } }), rule: "inputs.schema.properties.policy additionalProperties: false", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m03", kind: "mistake", title: "Required field missing (no amount)", target: FCID, input_raw: j({ currency_code: "CAD" }), rule: "inputs.schema required: [amount, currency_code]", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m04", kind: "mistake", title: "Wrong type (amount as a string)", target: FCID, input_raw: j({ ...FC, amount: "12.50" }), rule: "amount type: number", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m05", kind: "mistake", title: "Fraction where an integer is required", target: PRID, input_raw: j({ ...PR, risk_score_millis: 12.5 }), rule: "risk_score_millis type: integer", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m06", kind: "mistake", title: "Number above the contract maximum (5000 > 1000)", target: PRID, input_raw: j({ ...PR, risk_score_millis: 5000 }), rule: "risk_score_millis maximum: 1000", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m07", kind: "mistake", title: "Empty string where minLength is 1", target: PRID, input_raw: j({ ...PR, subject_ref: "" }), rule: "subject_ref minLength: 1", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m08", kind: "mistake", title: "String longer than maxLength (300 > 256)", target: PRID, input_raw: j({ ...PR, subject_ref: "r".repeat(300) }), rule: "subject_ref maxLength: 256", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m09", kind: "mistake", title: "Value outside the enum (\"maybe\")", target: PRID, input_raw: j({ ...PR, policy: { ...PR.policy, incomplete_evidence_action: "maybe" } }), rule: "incomplete_evidence_action enum: [allow, deny, review_required]", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m10", kind: "mistake", title: "Capability that does not exist", target: "formatting.format-money", input_raw: j(FC), rule: "only bundled / registered capabilities resolve", expect: { refused: true, layer: "runtime", suggested_code: "target_not_found" } },
  { id: "m11", kind: "mistake", title: "Version that does not exist (@9.9.9)", target: `${FCID}@9.9.9`, input_raw: j(FC), rule: "exact version must resolve", expect: { refused: true, layer: "runtime", suggested_code: "target_not_found" } },
  { id: "m12", kind: "mistake", title: "Lone surrogate (not valid Unicode)", target: FCID, input_raw: '{"amount":12.5,"currency_code":"\\ud800","locale":"en-US"}', rule: "input must be RFC 8785 canonicalizable", expect: { refused: true, layer: "runtime", suggested_code: "input_not_canonicalizable" } },
  { id: "m13", kind: "mistake", title: "Oversized input (2 MB string)", target: FCID, input_gen: { base: FC, pad_field: "locale", pad_char: "x", pad_len: 2000000 }, rule: "host input size limit; the guest should never be handed it", expect: { refused: true, layer: "runtime", suggested_code: "input_limit_exceeded" } },
  { id: "m14", kind: "mistake", title: "Malformed JSON (truncated)", target: FCID, input_raw: '{"amount": 12.5, "currency_code": "CAD"', rule: "input must be one JSON value", expect: { refused: true, layer: "runtime", suggested_code: "invalid_input" } },
  { id: "m15", kind: "mistake", title: "Call after shutdown", op: "after_shutdown", target: FCID, input_raw: j(FC), rule: "a stopped runtime accepts no operations", expect: { refused: true, layer: "runtime", suggested_code: "runtime_stopped" } },
  { id: "m16", kind: "mistake", title: "Tampered WASM (1 bit flipped, manifest digest unchanged)", op: "tampered", target: FCID, input_raw: j(FC), rule: "artifact sha256 must equal the declared digest", expect: { refused: true, layer: "runtime", suggested_code: "bundle_load_failed" } },
  { id: "m17", kind: "mistake", title: "Unsigned catalog WASM, strictest posture the host offers", op: "strict_posture", target: FCID, input_raw: j(FC), rule: "production posture refuses artifacts without a verifiable signature", expect: { refused: true, layer: "runtime", suggested_code: "artifact_unsigned" } },
];
const pack = {
  pack: "traverse-refusal-conformance", pack_version: "0.1.0", traverse_version: "0.17.1",
  about: "Host-agnostic refusal conformance pack. Every case names a capability, the exact input bytes (input_raw, or input_gen for large inputs) and what the contract says must happen. A host passes a case when it refuses (or runs, for controls) the way `expect` says. Hosts whose API takes parsed JSON must JSON.parse input_raw first and report a parse failure as layer `host`.",
  capabilities: [
    { reference: "formatting/formatting.format-currency@1.2.0", id: FCID, version: "1.2.0", artifact_digest: "sha256:e6bcb6bd6052ad65472b19dd52d464641279666179b8ac724bec11c7e56089fd" },
    { reference: "audio/audio.privacy-risk-evaluate@1.1.1", id: PRID, version: "1.1.1", artifact_digest: "sha256:73354780a23443a42e6ff78e3e44c02f1d0d0726b739704aa97cecbe056208e0", guest_refusal_output: { result_class: "invalid_request" } },
  ],
  ops: {
    submit: "default: init the bundle, submit target with input",
    after_shutdown: "init, shutdown, then submit",
    tampered: "init a copy of the bundle whose WASM has 1 bit flipped (declared digest unchanged), then submit",
    strict_posture: "init with the strictest security posture the host offers (e.g. SecurityPosture::Production), then submit a valid input to an unsigned catalog artifact",
  },
  target_syntax: "target is `id` or `id@version`. Hosts without a version parameter pass the string unchanged as the target id.",
  layers: {
    runtime: "Traverse refused before the capability guest ran (contract, identity, digest, posture or lifecycle check)",
    guest: "the guest WASM ran and refused on its own (refusal output or non-zero exit); Traverse did not enforce the rule",
    host: "code outside Traverse (the host app's own JSON parser) refused; Traverse never saw the call",
    none: "nothing refused: the call ran and returned normal output (FAILS OPEN for a mistake)",
  },
  cases,
};
writeFileSync(new URL("./refusals.json", import.meta.url), JSON.stringify(pack, null, 2) + "\n");
console.log("cases:", cases.length, "mistakes:", cases.filter((c) => c.kind === "mistake").length);
