// Grades every host's real observed result against the Spec 138 / model.execute contract
// (NOT against any single host). Writes proof/compare.json.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "conformance/model-refusals.json"), "utf8"));
const vector = JSON.parse(fs.readFileSync(path.join(root, "published/package/vector.json"), "utf8"));

const HOST_FILES = [
  { key: "node", label: "Node 24", sub: "traverse-embedder-web@0.17.1", file: "proof/node.json" },
  { key: "deno", label: "Deno 2.9", sub: "traverse-embedder-web@0.17.1", file: "proof/deno.json" },
  { key: "browser", label: "Chromium", sub: "traverse-embedder-web@0.17.1", file: "proof/browser.json" },
  { key: "rust", label: "Native Rust", sub: "traverse-runtime + embedder 0.17.1", file: "proof/native-rust.json" },
  { key: "dotnet", label: ".NET 8", sub: "NuGet TraverseEmbedder 0.17.1", file: "proof/dotnet.json" },
  { key: "mcp", label: "traverse-mcp", sub: "0.17.1 Mode A stdio", file: "proof/agent-mcp.json" },
];

const hosts = [];
for (const h of HOST_FILES) {
  const fp = path.join(root, h.file);
  if (!fs.existsSync(fp)) continue;
  const data = JSON.parse(fs.readFileSync(fp, "utf8"));
  hosts.push({ ...h, data, byId: Object.fromEntries(data.results.map((r) => [r.id, r])) });
}

function gradeCell(c, r, hostKey) {
  if (!r) return { verdict: "missing", note: "no result recorded" };

  // Controls: must allow AND match exact 56-byte golden tensor AND carry model_evidence
  if (c.expect === "allow") {
    if (r.stage === "completed" && r.output_match === true && r.model_evidence) {
      return { verdict: "exact", note: "allowed, bit-identical 56B tensor + model_evidence" };
    }
    if (r.stage === "completed" && r.output_match !== true) {
      return { verdict: "wrong_output", note: "allowed but output tensor mismatch" };
    }
    if (hostKey === "mcp" && r.code === "registry_registration_failed") {
      return { verdict: "host_gap", note: "Mode A lacks traverse.model-runtime connector (fails closed at registration)" };
    }
    return { verdict: "unexpected_refusal", note: `refused valid control: ${r.reason ?? r.code}` };
  }

  // Refusal cases: MUST NOT complete
  if (r.stage === "completed") {
    return { verdict: "fail_open", note: "FAIL OPEN: executed despite mistake" };
  }

  const expected = c.expected_reason;
  const actual = r.reason ?? r.code ?? null;

  // Check if host failed closed BEFORE reaching the specific mistake due to a missing host surface
  if (hostKey === "mcp" && r.code === "registry_registration_failed" && c.op !== "unbound") {
    return { verdict: "host_gap", note: "blocked earlier at registration (Mode A lacks traverse.model-runtime)" };
  }
  if (hostKey === "mcp" && r.code === "registry_registration_failed" && c.op === "unbound") {
    return { verdict: "reason_drift", note: "fails closed on missing connector, but at registration (registry_registration_failed) instead of connector_unavailable" };
  }
  if (hostKey === "rust" && c.op === "after_shutdown" && r.code === "bundle_load_failed") {
    return { verdict: "host_gap", note: "BundleEmbedder 0.17.1 cannot load model.execute bundle (no activate_mediated_connector)" };
  }

  if (actual === expected) {
    return { verdict: "exact", note: `refused with exact reason ${actual}` };
  }

  // Refused safely, but with a different error/reason code than the contract's canonical reason
  return {
    verdict: "reason_drift",
    note: `refused safely, reason drifted: got ${actual} (expected ${expected})`,
  };
}

const rows = [];
const counts = { total_cells: 0, exact: 0, reason_drift: 0, host_gap: 0, fail_open: 0, unexpected_refusal: 0, wrong_output: 0 };

for (const c of pack.cases) {
  const cells = {};
  for (const h of hosts) {
    const r = h.byId[c.id];
    const g = gradeCell(c, r, h.key);
    counts.total_cells++;
    counts[g.verdict] = (counts[g.verdict] ?? 0) + 1;
    cells[h.key] = {
      verdict: g.verdict,
      note: g.note,
      stage: r?.stage ?? null,
      registration_reason: r?.registration_reason ?? null,
      code: r?.code ?? null,
      reason: r?.reason ?? null,
      message: r?.message ?? null,
      output_match: r?.output_match ?? false,
      output_frame_hex: r?.output_frame_hex ?? null,
      model_evidence: r?.model_evidence ?? null,
      ms: r?.ms ?? null,
    };
  }
  // Check bit-identical control output across all hosts that completed
  const completedHexes = Object.values(cells).filter((x) => x.output_frame_hex).map((x) => x.output_frame_hex);
  const bitIdentical = completedHexes.length > 0 && completedHexes.every((x) => x === vector.cases[c.case_index ?? 0].output_frame_hex);

  rows.push({
    id: c.id,
    group: c.group,
    label: c.label,
    expect: c.expect,
    expected_reason: c.expected_reason,
    bit_identical: c.expect === "allow" ? bitIdentical : null,
    cells,
  });
}

// Per-host tallies
const hostSummaries = hosts.map((h) => {
  const tally = { exact: 0, reason_drift: 0, host_gap: 0, fail_open: 0, unexpected_refusal: 0 };
  for (const row of rows) {
    const v = row.cells[h.key].verdict;
    tally[v] = (tally[v] ?? 0) + 1;
  }
  return {
    key: h.key,
    label: h.label,
    sub: h.sub,
    host: h.data.host,
    sdk: h.data.sdk,
    architecture_note: h.data.architecture_note ?? null,
    tally,
  };
});

const summary = {
  generated_at: new Date().toISOString(),
  pack_id: pack.pack_id,
  traverse_version: pack.traverse_version,
  capability: pack.capability,
  model_package: pack.model_package,
  case_count: pack.cases.length,
  host_count: hosts.length,
  counts,
  hosts: hostSummaries,
  rows,
};

fs.writeFileSync(path.join(root, "proof/compare.json"), JSON.stringify(summary, null, 2) + "\n");

console.log(`Compare: ${summary.case_count} cases x ${summary.host_count} hosts = ${counts.total_cells} cells`);
console.log(`  exact=${counts.exact}  reason_drift=${counts.reason_drift}  host_gap=${counts.host_gap}  fail_open=${counts.fail_open}`);
for (const hs of hostSummaries) {
  console.log(`  ${hs.label.padEnd(14)} exact=${String(hs.tally.exact).padEnd(3)} drift=${String(hs.tally.reason_drift).padEnd(3)} gap=${String(hs.tally.host_gap).padEnd(3)} fail_open=${hs.tally.fail_open}`);
}
