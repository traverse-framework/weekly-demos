// Grades every host against the scenario contract and compares normalized evidence across hosts.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { renderPage, CSS } from "../public/render.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const HOSTS = ["node", "deno", "chromium", "native", "dotnet", "mcp"];
export const MODEL_HOSTS = HOSTS.filter((h) => h !== "mcp");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const stable = (v) => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]"
  : v && typeof v === "object" ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}"
  : JSON.stringify(v ?? null);

const REG_REASONS = {
  tampered_manifest: "signature_invalid",
  tampered_wasm: "digest_mismatch",
  restricted: "rights_policy_denied",
  reregister_revoked: "package_revoked",
};

function normalize(r) {
  return {
    id: r.id, action: r.action,
    registration: r.registration ? {
      package: r.registration.package, outcome: r.registration.outcome,
      code: r.registration.code ?? null, reason: r.registration.reason ?? null,
    } : null,
    selected: r.selected, active_route: r.active_route ?? null, status: r.status,
    model_version: r.model_version ?? null, model_digest: r.model_digest ?? null,
    package_status: r.package_status ?? null, status_reason: r.status_reason ?? null,
    license_id: r.license_id ?? null, tensor_bytes: r.tensor_bytes,
    tensor_sha256: r.tensor_sha256 ?? null, digit: r.digit ?? null, score_millis: r.score_millis ?? null,
    error_code: r.error_code ?? null, error_reason: r.error_reason ?? null,
    downstream_invocations: r.downstream_invocations,
    downstream: r.downstream ? { status: r.downstream.status, state: r.downstream.state, output_sha256: r.downstream.output_sha256 } : null,
  };
}

function logits(hex) {
  const b = Buffer.from(hex, "hex");
  return Array.from({ length: 10 }, (_, i) => b.readFloatLE(16 + 4 * i));
}

export function loadData() {
  const spec = read("conformance/scenarios.json");
  const models = read("published/models.json");
  const catalog = read("published/catalog.json");
  const hosts = {};
  for (const h of HOSTS) if (fs.existsSync(path.join(root, "proof", h + ".json"))) hosts[h] = read("proof/" + h + ".json");
  return { spec, models, catalog, hosts };
}

function grade(sc, r, models, spec) {
  const errs = [];
  const check = (ok, msg) => { if (!ok) errs.push(msg); };
  if (!r) return ["missing result"];
  const e = sc.expected;
  const index = spec.scenarios.indexOf(sc);
  const cutover = spec.scenarios.findIndex(s => s.action === "cutover");
  const active = index >= cutover ? "v2" : "v1";
  const selected = sc.route === "current" ? active : sc.route;
  const pin = models.packages[selected].pin;
  check(r.active_route === active, "active route");
  check(r.selected === selected, "selected model");
  check(r.package_status === e.status, "package status");
  if ((r.registration?.outcome ?? null) !== e.registration) errs.push("registration outcome");
  if (e.registration === "rejected") check(r.registration?.reason === REG_REASONS[sc.action], "registration reason");
  if (e.status === "revoked") {
    check(r.status === "error", "revoked call must fail");
    check(r.error_code === "model_unavailable" && r.error_reason === "package_revoked", "revocation error");
    check(r.tensor_bytes === 0 && !r.tensor_sha256, "revoked call produced output");
    check(r.downstream_invocations === 0 && !r.downstream, "revoked call reached downstream");
    check(r.status_reason === spec.revocation.reason, "revocation reason");
  } else {
    const sample = models.samples[sc.sample];
    const ref = sample.reference[selected];
    check(r.status === "ok", "request failed");
    check(r.model_version === pin.version && String(r.model_digest).replace(/^sha256:/, "") === pin.digest, "model evidence pin");
    check(r.license_id === pin.rights.license_id, "license evidence");
    check(r.tensor_bytes === 56 && !!r.tensor_hex && sha(Buffer.from(r.tensor_hex ?? "", "hex")) === r.tensor_sha256, "tensor integrity");
    check(r.digit === ref.digit && r.score_millis === ref.score_millis, "prediction differs from ONNX Runtime reference");
    if (e.status === "deprecated") check(r.status_reason === spec.deprecation.reason, "deprecation replacement metadata");
    else check(!r.status_reason, "unexpected status reason");
    check(r.downstream_invocations === 1 && r.downstream?.status === "ok", "downstream capability");
    check(r.downstream?.state === (ref.score_millis >= spec.read_policy.minimum_score_millis ? "provisional" : "unknown"), "downstream state");
  }
  return errs;
}

export function build() {
  const data = loadData();
  const { spec, models, hosts, catalog } = data;
  const allow = fs.readFileSync(path.join(root, "catalog.allowlist"), "utf8").split("\n").map(l => l.replace(/#.*/, "").trim()).filter(Boolean);
  const refs = (catalog.capabilities ?? []).map(c => c.reference);
  if (!catalog._minimal || stable([...allow].sort()) !== stable([...refs].sort())) throw new Error("catalog does not match catalog.allowlist");

  const pubRaw = Buffer.from(models.trusted_public_key_hex, "hex");
  const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pubRaw]), format: "der", type: "spki" });
  const packages = {};
  for (const [name, p] of Object.entries(models.packages)) {
    const mb = fs.readFileSync(path.join(root, p.manifest_path));
    const sig = read(p.signature_path);
    const valid = crypto.verify(null, mb, pub, Buffer.from(sig.signature, "hex"));
    const wasmOk = sha(fs.readFileSync(path.join(root, p.wasm_path))) === p.wasm_sha256;
    if (!valid || !wasmOk || sha(mb) !== p.pin.digest) throw new Error("invalid signed package: " + name);
    packages[name] = { version: p.pin.version, digest: p.pin.digest, wasm_sha256: p.wasm_sha256, license: p.pin.rights.license_id, signature_valid: valid };
  }

  const present = MODEL_HOSTS.filter(h => hosts[h]);
  const referenceHost = present[0] ?? null;
  const cells = {};
  const summaries = {};
  for (const h of Object.keys(hosts)) {
    const proof = hosts[h];
    cells[h] = {};
    let prev = "0".repeat(64);
    const audit = [];
    for (const sc of spec.scenarios) {
      const r = proof.scenarios.find(x => x.id === sc.id);
      const ref = referenceHost ? hosts[referenceHost].scenarios.find(x => x.id === sc.id) : null;
      if (h === "mcp") {
        const refused = !!r && r.status === "error" && r.error_reason === "missing_required_connector";
        const downstreamMatch = sc.expected.status === "revoked"
          ? !!r && r.downstream_invocations === 0
          : !!r?.downstream && r.downstream.output_sha256 === ref?.downstream?.output_sha256;
        cells[h][sc.id] = { passed: false, conformant_refusal: refused, downstream_match: downstreamMatch, differences: [], errors: refused ? [] : ["unexpected MCP model result"] };
        continue;
      }
      const errors = grade(sc, r, models, spec);
      const n = r ? normalize(r) : null;
      const rn = ref ? normalize(ref) : null;
      const differences = n && rn ? Object.keys(rn).filter(k => stable(n[k]) !== stable(rn[k])) : ["missing"];
      cells[h][sc.id] = { passed: errors.length === 0 && differences.length === 0, differences, errors };
      if (n) {
        const entry = sha(stable({ prev, id: sc.id, evidence: n }));
        audit.push({ id: sc.id, previous: prev, entry });
        prev = entry;
      }
    }
    if (h === "mcp") {
      summaries[h] = {
        model_supported: false,
        conformant_refusals: Object.values(cells[h]).filter(c => c.conformant_refusal).length,
        independent_downstream_matches: spec.scenarios.filter(sc => sc.expected.status !== "revoked" && cells[h][sc.id].downstream_match).length,
      };
    } else {
      const ss = proof.scenarios;
      const served = ss.filter((r, i) => spec.scenarios[i]?.route === "current");
      let maxDelta = 0;
      summaries[h] = {
        model_supported: true,
        passed: Object.values(cells[h]).filter(c => c.passed).length,
        total: spec.scenarios.length,
        served_requests: served.length,
        successful_served_requests: served.filter(r => r.status === "ok").length,
        rejected_registrations: ss.filter(r => r.registration?.outcome === "rejected").length,
        revoked_calls_refused: ss.filter(r => r.status === "error" && r.error_reason === "package_revoked").length,
        revoked_downstream_calls: ss.filter(r => r.package_status === "revoked").reduce((a, r) => a + r.downstream_invocations, 0),
        audit_head: prev, audit,
      };
      for (const r of ss) {
        const sc = spec.scenarios.find(s => s.id === r.id);
        const ref = hosts[referenceHost].scenarios.find(s => s.id === r.id);
        if (sc && r.tensor_hex && ref?.tensor_hex) {
          const a = logits(r.tensor_hex), b = logits(ref.tensor_hex);
          a.forEach((v, i) => { maxDelta = Math.max(maxDelta, Math.abs(v - b[i])); });
        }
      }
      summaries[h].max_logit_delta_vs_reference = maxDelta;
    }
  }
  const heads = [...new Set(present.map(h => summaries[h].audit_head))];
  const totalPassed = present.reduce((a, h) => a + summaries[h].passed, 0);
  const compare = {
    demo: "live-model-hot-swap", traverse_version: "0.17.1",
    reference_host: referenceHost,
    model_hosts: present, missing_hosts: HOSTS.filter(h => !hosts[h]),
    total_passed: totalPassed, total_cells: present.length * spec.scenarios.length,
    all_full_model_hosts_conformant: present.length === MODEL_HOSTS.length && present.every(h => summaries[h].passed === spec.scenarios.length),
    audit_note: "Hash chain computed by tools/build-report.mjs from each host's recorded evidence, excluding timings.",
    distinct_audit_heads: heads.length,
    audit_heads_identical: heads.length === 1,
    totals: {
      served_requests: present.reduce((a, h) => a + summaries[h].served_requests, 0),
      successful_served_requests: present.reduce((a, h) => a + summaries[h].successful_served_requests, 0),
      rejected_registrations: present.reduce((a, h) => a + summaries[h].rejected_registrations, 0),
      revoked_calls_refused: present.reduce((a, h) => a + summaries[h].revoked_calls_refused, 0),
      revoked_downstream_calls: present.reduce((a, h) => a + summaries[h].revoked_downstream_calls, 0),
    },
    packages, hosts: summaries, cells,
  };
  fs.writeFileSync(path.join(root, "proof/compare.json"), JSON.stringify(compare, null, 2) + "\n");
  const payload = viewData({ ...data, compare });
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Live model hot-swap: Traverse v0.17.1 static report</title><style>' + CSS + '</style></head><body><main class="page">' +
    renderPage(payload, { live: false }) + '</main><script>' + staticScript + '</' + 'script></body></html>\n';
  fs.writeFileSync(path.join(root, "docs/report.html"), html);
  return compare;
}

const staticScript = [
  "document.addEventListener('click', (e) => {",
  " const t = e.target.closest('[data-select]');",
  " if (!t) return;",
  " const id = t.dataset.select;",
  " document.querySelectorAll('[data-trace]').forEach(x => x.hidden = x.dataset.trace !== id);",
  " document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('selected', x.dataset.tab === id));",
  "});",
].join("\n");

export function viewData({ spec, models, hosts, compare, catalog }) {
  return {
    spec,
    models: {
      key_id: models.key_id,
      packages: Object.fromEntries(Object.entries(models.packages).map(([k, p]) => [k, { label: p.label, source: p.source, pin: p.pin, wasm_sha256: p.wasm_sha256 }])),
      samples: models.samples.map(({ input_frame_hex, ...s }) => s),
    },
    catalog_count: catalog.capabilities.length,
    hosts: Object.fromEntries(Object.entries(hosts).map(([k, h]) => [k, {
      host: h.host, sdk: h.sdk, execution_path: h.execution_path,
      scenarios: h.scenarios.map(({ tensor_hex, runtime_events, ...s }) => s),
    }])),
    compare,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const c = build();
  console.log("compare: " + c.total_passed + "/" + c.total_cells + " cells passed; audit heads identical=" + c.audit_heads_identical + "; missing=" + (c.missing_hosts.join(",") || "none"));
  for (const [h, cells] of Object.entries(c.cells)) {
    for (const [id, cell] of Object.entries(cells)) {
      if (cell.errors.length || cell.differences.length || (h === "mcp" && !cell.downstream_match))
        console.log(" ", h, id, JSON.stringify(cell));
    }
  }
  if (process.argv.includes("--strict") && c.total_passed !== c.total_cells) process.exitCode = 1;
}
