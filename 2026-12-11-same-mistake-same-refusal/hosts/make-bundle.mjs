// Builds bundle/ from the MINIMAL catalog (2 real catalog WASM capabilities) and a tampered copy.
// Refuses a full registry catalog or one that differs from catalog.allowlist. Downloads each
// capability WASM from its catalog artifact URL (once) and refuses bytes whose sha256 differs from
// the catalog digest. bundle-tampered/ is the same bundle with ONE bit flipped in one capability
// WASM while every manifest still names the original digest (the "tampered artifact" mistake).
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { createHash } from "node:crypto";

const allow = readFileSync("catalog.allowlist", "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
const catalog = JSON.parse(readFileSync("published/catalog.json", "utf8"));
if (!catalog._minimal || !Array.isArray(catalog.capabilities)) throw new Error("published/catalog.json is not a minimal catalog; run: node tools/minimal-catalog.mjs --allowlist catalog.allowlist --out published/catalog.json");
const refs = catalog.capabilities.map((e) => e.reference);
if (refs.length !== allow.length || allow.some((r) => !refs.includes(r))) throw new Error(`published/catalog.json entries [${refs}] do not match catalog.allowlist [${allow}]`);

const sha = (b) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
const rt = sha(readFileSync("bundle/runtime/runtime.wasm"));
const rtWant = "sha256:" + readFileSync("bundle/runtime/runtime.wasm.sha256", "utf8").trim().split(/\s+/)[0].replace(/^sha256:/, "");
if (rt !== rtWant) throw new Error(`runtime.wasm ${rt} != release ${rtWant}`);

const components = [];
for (const entry of catalog.capabilities) {
  const c = entry.contract;
  const dir = `bundle/components/${c.id}`;
  mkdirSync(dir, { recursive: true });
  const wasmName = c.artifact.url.split("/").pop();
  const wasmPath = `${dir}/${wasmName}`;
  if (!existsSync(wasmPath)) {
    const res = await fetch(c.artifact.url);
    if (!res.ok) throw new Error(`download ${c.artifact.url}: ${res.status}`);
    writeFileSync(wasmPath, Buffer.from(await res.arrayBuffer()));
  }
  const digest = sha(readFileSync(wasmPath));
  if (digest !== c.artifact.digest) throw new Error(`${entry.reference}: wasm ${digest} != catalog ${c.artifact.digest}`);
  writeFileSync(`${dir}/contract.json`, JSON.stringify(c, null, 2));
  const component_id = `catalog.${c.id}`;
  writeFileSync(`${dir}/component.manifest.json`, JSON.stringify({
    component_id, version: c.version, schema_version: "1.0.0",
    capability_id: c.id, capability_version: c.version, execution_mode: "wasm",
    contract_path: "contract.json", wasm_binary_path: wasmName, wasm_digest: digest,
    runtime_constraints: {}, permitted_targets: ["local", "browser"], dependencies: [],
    connector_requirements: c.connector_requirements ?? [], validation_evidence: [],
  }, null, 2));
  components.push({ component_id, version: c.version, digest, manifest_path: `components/${c.id}/component.manifest.json` });
  console.log("component", entry.reference, digest);
}
writeFileSync("bundle/app.manifest.json", JSON.stringify({
  app_id: "weekly-same-mistake-same-refusal", version: "0.17.1", schema_version: "1.0.0",
  workspace_defaults: { workspace_id: "local-default", registry_scope: "private" },
  components, workflows: [], model_dependencies: [],
  config_schema: { type: "object", required: ["workspace_id"], properties: { workspace_id: { type: "string" } }, additionalProperties: false },
  default_config: { workspace_id: "local-default" },
  placement_policy: { preferred_targets: ["local", "browser"], allow_fallback: false },
  public_surfaces: ["http_json"],
}, null, 2));

// Tampered copy: one bit flipped near the end of format-currency's WASM, manifests untouched.
rmSync("bundle-tampered", { recursive: true, force: true });
cpSync("bundle", "bundle-tampered", { recursive: true });
const tw = "bundle-tampered/components/formatting.format-currency/format-currency-agent.wasm";
const b = readFileSync(tw); b[b.length - 100] ^= 0x01; writeFileSync(tw, b);
console.log("tampered copy:", tw, sha(b), "(manifest still says", components[0].digest + ")");
console.log("bundle ok:", components.length, "components; runtime.wasm", rt);
