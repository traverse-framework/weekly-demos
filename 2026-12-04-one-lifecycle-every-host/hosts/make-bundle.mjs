// Builds bundle/ from two demo-local compatible-mode capabilities. They carry no WASM and the demo
// executes no catalog capability, so there is no catalog and nothing to download except runtime.wasm
// (fetch.sh). runtime.wasm must match the release digest file.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const sha = (b) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
const rt = sha(readFileSync("bundle/runtime/runtime.wasm"));
const rtWant = "sha256:" + readFileSync("bundle/runtime/runtime.wasm.sha256", "utf8").trim().split(/\s+/)[0].replace(/^sha256:/, "");
if (rt !== rtWant) throw new Error(`runtime.wasm ${rt} != release ${rtWant}`);

// A platform wrapper (think native camera or card-reader UI) whose start/stop/kill lifecycle is owned
// by runtime.wasm on every host (Spec 072 1.1.0). No WASM, no artifact bytes (FR-010).
export const COMPATIBLE = [
  { id: "demo.checkout-scanner", summary: "Demo compatible-mode platform wrapper: a checkout barcode-scanner session.", platforms: ["linux", "web", "macos", "windows", "ios", "android"] },
  { id: "demo.ios-haptics", summary: "Demo compatible-mode platform wrapper that only exists on iOS.", platforms: ["ios"] },
];

const contractFor = (cap) => ({
  kind: "capability_contract", schema_version: "1.0.0",
  id: cap.id, namespace: "demo", name: cap.id.split(".").pop(), version: "1.0.0", lifecycle: "active",
  owner: { team: "traverse-core", contact: "enrico.piovesan10@gmail.com" },
  summary: cap.summary, description: cap.summary,
  use_cases: [{
    scenario: `As a demo author, I want ${cap.id} to be a platform wrapper whose start, stop and kill lifecycle is owned by the runtime, so that every host behaves the same.`,
    input_example: { lane: 3 }, output_example: {}, happy: true, persona_ref: "demo-author",
  }],
  inputs: { schema: { type: "object", additionalProperties: true } },
  outputs: { schema: { type: "object", additionalProperties: true } },
  preconditions: [{ id: "platform-supported", description: "The host platform is in the capability's platform allowlist." }],
  postconditions: [{ id: "lifecycle-owned-by-runtime", description: "Instance ids, one-instance-at-a-time and lifecycle events come from the runtime, not the wrapper." }],
  side_effects: [{ kind: "memory_only", description: "None. The demo wrapper has no real device behind it." }],
  emits: [], consumes: [],
  permissions: [{ id: cap.id }],
  execution: {
    binary_format: "wasm", entrypoint: { kind: "wasi-command", command: "run" }, preferred_targets: ["local"],
    constraints: { host_api_access: "none", network_access: "forbidden", filesystem_access: "none" },
  },
  policies: [], dependencies: [],
  provenance: { source: "greenfield", author: "enricopiovesan", created_at: "2026-12-04T00:00:00Z", spec_ref: null, adr_refs: [], exception_refs: [] },
  evidence: [], service_type: "stateless", permitted_targets: ["local"], event_trigger: null, connector_requirements: [], state_schema: null,
  artifact_type: "native",
  licensing: {
    spdx_expression: "Apache-2.0", commercial_use: "allowed", redistribution: "allowed", attribution_required: true,
    verification: { status: "maintainer-declared" }, license_files: ["LICENSE"], source_url: "https://github.com/traverse-framework/weekly-demos/blob/main/LICENSE",
  },
  risk: {
    effect_class: "pure_read", determinism_class: "deterministic",
    data_flow: { accepted_data_classifications: [], produced_data_classifications: [], egress_policy: "denied" },
    reliability: { idempotency_required: false, retryable: true, compensation_available: true },
  },
});

const components = [];
for (const cap of COMPATIBLE) {
  const dir = `bundle/components/${cap.id}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/contract.json`, JSON.stringify(contractFor(cap), null, 2));
  writeFileSync(`${dir}/wrapper.json`, JSON.stringify({ kind: "compatible_wrapper", capability_id: cap.id }, null, 2));
  const component_id = `demo.${cap.id.split(".").pop()}-component`;
  writeFileSync(`${dir}/component.manifest.json`, JSON.stringify({
    component_id, version: "1.0.0", schema_version: "1.0.0",
    capability_id: cap.id, capability_version: "1.0.0", execution_mode: "compatible",
    platforms: cap.platforms, wrapper_path: "wrapper.json",
    contract_path: "contract.json",
    runtime_constraints: { host_api_access: "none", network_access: "forbidden", filesystem_access: "none" },
    permitted_targets: ["local", "browser"], dependencies: [], connector_requirements: [], validation_evidence: [],
  }, null, 2));
  components.push({ component_id, version: "1.0.0", digest: sha(readFileSync(`${dir}/wrapper.json`)), manifest_path: `components/${cap.id}/component.manifest.json` });
  console.log("compatible", cap.id, cap.platforms.join(","));
}

writeFileSync("bundle/app.manifest.json", JSON.stringify({
  app_id: "weekly-one-lifecycle-every-host", version: "0.17.1", schema_version: "1.0.0",
  workspace_defaults: { workspace_id: "local-default", registry_scope: "private" },
  components, workflows: [], model_dependencies: [],
  config_schema: { type: "object", required: ["workspace_id"], properties: { workspace_id: { type: "string" } }, additionalProperties: false },
  default_config: { workspace_id: "local-default" },
  placement_policy: { preferred_targets: ["local", "browser"], allow_fallback: false },
  public_surfaces: ["http_json"],
}, null, 2));
console.log("bundle ok:", components.length, "compatible components; runtime.wasm", rt);
