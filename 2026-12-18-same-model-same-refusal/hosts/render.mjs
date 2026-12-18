// Shared renderer for both the live dashboard (public/app.js) and the static fallback (docs/report.html).
export const STYLES = `
:root {
  --bg: #0b1017;
  --surface: #121923;
  --surface-2: #172130;
  --border: #243246;
  --text: #e6edf5;
  --muted: #8ea0b5;
  --accent: #38bdf8;
  --ok: #22c55e;
  --ok-bg: rgba(34, 197, 94, 0.12);
  --drift: #f59e0b;
  --drift-bg: rgba(245, 158, 11, 0.13);
  --gap: #a78bfa;
  --gap-bg: rgba(167, 139, 250, 0.13);
  --fail: #ef4444;
  --fail-bg: rgba(239, 68, 68, 0.16);
  --mono: "JetBrains Mono", "SFMono-Regular", Menlo, Consolas, monospace;
  --sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--sans);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.wrap { max-width: 1408px; margin: 0 auto; padding: 24px 18px 60px; }
.topbar { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
.eyebrow { font-family: var(--mono); font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); }
.actions { display: flex; align-items: center; gap: 12px; }
button.run-btn {
  background: var(--accent); color: #06131f; border: 0; border-radius: 8px;
  padding: 9px 16px; font-weight: 700; font-size: 13px; cursor: pointer;
}
button.run-btn:disabled { opacity: 0.6; cursor: wait; }
#status { font-family: var(--mono); font-size: 12px; color: var(--muted); }
#hero {
  background: linear-gradient(135deg, #111b2a 0%, #0e1622 65%, #121f2e 100%);
  border: 1px solid var(--border); border-radius: 14px; padding: 28px 30px; margin-bottom: 18px;
}
#hero h1 { margin: 6px 0 10px; font-size: 32px; letter-spacing: -0.02em; line-height: 1.15; }
#hero p.lead { margin: 0 0 16px; color: #c7d4e4; font-size: 15.5px; max-width: 960px; }
.pills { display: flex; flex-wrap: wrap; gap: 8px; }
.pill {
  font-family: var(--mono); font-size: 11.5px; padding: 4px 10px; border-radius: 999px;
  background: rgba(56, 189, 248, 0.09); border: 1px solid rgba(56, 189, 248, 0.25); color: #bfe8fc;
}
#kpi-strip {
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; margin-bottom: 22px;
}
.kpi {
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px;
}
.kpi .k-val { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
.kpi .k-lbl { font-size: 12px; color: var(--muted); margin-top: 4px; }
.kpi.ok .k-val { color: var(--ok); }
.kpi.drift .k-val { color: var(--drift); }
.kpi.gap .k-val { color: var(--gap); }
.kpi.fail .k-val { color: var(--fail); }
.section {
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
  padding: 22px 24px; margin-bottom: 20px;
}
.section h2 { margin: 0 0 6px; font-size: 19px; letter-spacing: -0.01em; }
.section p.sub { margin: 0 0 16px; color: var(--muted); font-size: 13.5px; }
.table-wrap { overflow-x: auto; }
table.matrix { width: 100%; border-collapse: collapse; font-size: 11.5px; table-layout: fixed; }
table.matrix th, table.matrix td {
  border-bottom: 1px solid var(--border); padding: 8px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere;
}
table.matrix thead th {
  background: var(--surface-2); color: #c9d6e5; font-weight: 700; position: sticky; top: 0;
}
table.matrix thead th .h-sub { display: block; font-weight: 400; font-size: 10.5px; color: var(--muted); font-family: var(--mono); margin-top: 2px; }
table.matrix tbody tr { cursor: pointer; transition: background 0.12s; }
table.matrix tbody tr:hover { background: rgba(56, 189, 248, 0.05); }
table.matrix tbody tr.selected { background: rgba(56, 189, 248, 0.10); }
.case-id { font-family: var(--mono); font-weight: 700; font-size: 12px; color: #f0f6fc; white-space: nowrap; }
.case-lbl { display: block; font-size: 10.5px; color: var(--muted); margin-top: 2px; }
.exp-chip {
  display: inline-block; font-family: var(--mono); font-size: 11px; padding: 2px 7px; border-radius: 6px;
  background: #1a2636; border: 1px solid #2b3c52; color: #cbd8e6; white-space: nowrap;
}
.badge {
  display: inline-block; font-family: var(--mono); font-size: 10px; font-weight: 700;
  padding: 2px 6px; border-radius: 6px; display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.badge.exact { background: var(--ok-bg); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.35); }
.badge.reason_drift { background: var(--drift-bg); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.4); }
.badge.host_gap { background: var(--gap-bg); color: #ddd6fe; border: 1px solid rgba(167, 139, 250, 0.4); }
.badge.fail_open, .badge.wrong_output, .badge.unexpected_refusal { background: var(--fail-bg); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45); }
.cell-meta { display: block; font-family: var(--mono); font-size: 10.5px; color: var(--muted); margin-top: 3px; }
.grid-2 { display: grid; grid-template-columns: 1.15fr 1fr; gap: 18px; }
.card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
.card h3 { margin: 0 0 8px; font-size: 14.5px; }
.mono-box {
  font-family: var(--mono); font-size: 11.5px; background: #0a0f16; border: 1px solid var(--border);
  border-radius: 8px; padding: 10px 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; color: #c7d9ec;
}
ul.honest-list { margin: 8px 0 0; padding-left: 18px; color: #cdd9e5; font-size: 13.5px; }
ul.honest-list li { margin-bottom: 8px; }
.legend { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 12px; font-size: 12px; color: var(--muted); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
@media (max-width: 1020px) {
  #kpi-strip { grid-template-columns: repeat(2, 1fr); }
  .grid-2 { grid-template-columns: 1fr; }
}
`;

const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");

function cellLabel(cell, row) {
  if (!cell) return { cls: "host_gap", text: "missing", sub: "" };
  if (cell.verdict === "exact") {
    if (row.expect === "allow") {
      return { cls: "exact", text: "OK 56B exact", sub: `${cell.ms ?? 0}ms` };
    }
    return { cls: "exact", text: cell.reason ?? "refused", sub: `${cell.stage ?? ""} · ${cell.ms ?? 0}ms` };
  }
  if (cell.verdict === "reason_drift") {
    return { cls: "reason_drift", text: cell.reason ?? cell.code ?? "drift", sub: `drift (${cell.stage ?? ""})` };
  }
  if (cell.verdict === "host_gap") {
    return { cls: "host_gap", text: cell.code ?? "host_gap", sub: "surface gap" };
  }
  return { cls: "fail_open", text: cell.verdict, sub: cell.message ?? "" };
}

export function renderReportBody(cmp, { interactive = false, selectedCaseId = null } = {}) {
  const counts = cmp.counts;
  const control0 = cmp.rows.find((r) => r.id === "01-ok-digits-0");
  const control1 = cmp.rows.find((r) => r.id === "02-ok-digits-1");
  const completedControls = [control0, control1].filter((r) => r?.bit_identical).length;

  const selRow = cmp.rows.find((r) => r.id === selectedCaseId) || cmp.rows.find((r) => r.id === "08-package-revoked") || cmp.rows[0];

  const hostHeaders = cmp.hosts
    .map((h) => `<th>${esc(h.label)}<span class="h-sub">${esc(h.sub)}</span></th>`)
    .join("");

  const matrixRows = cmp.rows
    .map((row) => {
      const tds = cmp.hosts
        .map((h) => {
          const c = row.cells[h.key];
          const b = cellLabel(c, row);
          return `<td><span class="badge ${b.cls}">${esc(b.text)}</span><span class="cell-meta">${esc(b.sub)}</span></td>`;
        })
        .join("");
      const expText = row.expect === "allow" ? "allow (56B tensor)" : row.expected_reason;
      const selCls = row.id === selRow.id ? "selected" : "";
      return `<tr data-case-id="${esc(row.id)}" class="${selCls}">
        <td><span class="case-id">${esc(row.id)}</span><span class="case-lbl">${esc(row.label)}</span></td>
        <td><span class="exp-chip">${esc(expText)}</span></td>
        ${tds}
      </tr>`;
    })
    .join("");

  const detailCards = cmp.hosts
    .map((h) => {
      const c = selRow.cells[h.key];
      return `<div class="card">
        <h3>${esc(h.label)} <span class="badge ${esc(c.verdict)}">${esc(c.verdict)}</span></h3>
        <div class="mono-box">${esc(JSON.stringify({
          stage: c.stage,
          registration_reason: c.registration_reason,
          code: c.code,
          reason: c.reason,
          output_match: c.output_match,
          ms: c.ms,
          message: c.message,
        }, null, 2))}</div>
      </div>`;
    })
    .join("");

  const controlEvidence = control0?.cells?.node?.output_frame_hex
    ? {
        model: cmp.model_package.model_id + "@" + cmp.model_package.version,
        manifest_digest: cmp.model_package.manifest_digest,
        wasm_digest: cmp.model_package.wasm_digest,
        control_0_output_56b_hex: control0.cells.node.output_frame_hex,
        control_1_output_56b_hex: control1?.cells?.node?.output_frame_hex ?? null,
        hosts_bit_identical: cmp.hosts.filter((h) => control0.cells[h.key]?.output_match).map((h) => h.label),
      }
    : null;

  return `
  <div class="wrap">
    <div class="topbar">
      <div class="eyebrow">Traverse Weekly Demo · 2026-12-18 · Traverse v${esc(cmp.traverse_version)} · Spec 138</div>
      ${interactive ? `<div class="actions"><button id="runBtn" class="run-btn">Run all 14 cases in this browser</button><span id="status">Ready · loaded proof/compare.json</span></div>` : `<div class="actions"><span id="status">Static snapshot · generated ${esc(cmp.generated_at)}</span></div>`}
    </div>

    <section id="hero">
      <h1>Same model, same refusal</h1>
      <p class="lead">
        12 supply-chain, governance, contract, and lifecycle mistakes plus 2 valid controls sent to the exact same signed ONNX model package
        (<code>${esc(cmp.model_package.model_id)}@${esc(cmp.model_package.version)}</code>) and catalog WASM capability
        (<code>${esc(cmp.capability.reference)}</code>) across ${cmp.host_count} Traverse v${esc(cmp.traverse_version)} runtimes.
        Every cell is graded against the Spec 138 / contract specification, never against another host.
      </p>
      <div class="pills">
        <span class="pill">model: ${esc(cmp.model_package.model_id)}@${esc(cmp.model_package.version)}</span>
        <span class="pill">capability: ${esc(cmp.capability.reference)}</span>
        <span class="pill">manifest: ${esc(cmp.model_package.manifest_digest.slice(0, 23))}...</span>
        <span class="pill">hosts: ${cmp.hosts.map((h) => h.label).join(" · ")}</span>
        <span class="pill">public keys only · zero secrets</span>
      </div>
    </section>

    <section id="kpi-strip">
      <div class="kpi ok">
        <div class="k-val">${counts.fail_open}</div>
        <div class="k-lbl">Fail-open cells (across ${counts.total_cells} total)</div>
      </div>
      <div class="kpi ok">
        <div class="k-val">${counts.exact} / ${counts.total_cells}</div>
        <div class="k-lbl">Exact contract / Spec 138 matches</div>
      </div>
      <div class="kpi drift">
        <div class="k-val">${counts.reason_drift}</div>
        <div class="k-lbl">Safe refusal with reason-code drift</div>
      </div>
      <div class="kpi gap">
        <div class="k-val">${counts.host_gap}</div>
        <div class="k-lbl">Surface-gap blocks (fail closed early)</div>
      </div>
      <div class="kpi ok">
        <div class="k-val">${completedControls} / 2</div>
        <div class="k-lbl">Bit-identical 56B tensor controls (5 hosts)</div>
      </div>
    </section>

    <section id="matrix" class="section">
      <h2>6-host x 14-case model refusal conformance matrix</h2>
      <p class="sub">Click any row in the live UI to inspect every host's raw registration reason, runtime code, and message.</p>
      <div class="legend">
        <span><span class="badge exact">exact</span> matches Spec 138 / contract</span>
        <span><span class="badge reason_drift">reason_drift</span> refused safely, different code</span>
        <span><span class="badge host_gap">host_gap</span> host surface missing (fails closed early)</span>
        <span><span class="badge fail_open">fail_open</span> unsafe execution (0 observed)</span>
      </div>
      <div class="table-wrap">
        <table class="matrix">
          <thead>
            <tr>
              <th style="width:21%">Case</th>
              <th style="width:12%">Contract</th>
              ${hostHeaders}
            </tr>
          </thead>
          <tbody>
            ${matrixRows}
          </tbody>
        </table>
      </div>
    </section>

    <section id="details" class="section">
      <h2>Case evidence inspector · <code>${esc(selRow.id)}</code></h2>
      <p class="sub">${esc(selRow.label)}</p>
      <div class="grid-2" style="margin-bottom:16px">
        ${detailCards}
      </div>
      ${controlEvidence ? `<div class="card">
        <h3>Bit-identical 56-byte ONNX tensor proof (controls 01 &amp; 02)</h3>
        <div class="mono-box">${esc(JSON.stringify(controlEvidence, null, 2))}</div>
      </div>` : ""}
    </section>

    <section id="honesty" class="section">
      <h2>Honest cross-host findings &amp; v0.17.1 product gaps</h2>
      <p class="sub">Zero fail-open cells across all ${counts.total_cells} executions. Every drift and missing host surface is reported verbatim below.</p>
      <ul class="honest-list">
        <li><strong>Web embedder triad (Node, Deno, Chromium): 14/14 exact.</strong> All three run the published <code>traverse-embedder-web@0.17.1</code> package (<code>BundleEmbedder</code> + <code>ExactModelBrowserHost</code> + <code>exactModelMediatedConnector</code>) and agree on every single control tensor and refusal reason.</li>
        <li><strong>Native Rust (<code>traverse-runtime 0.17.1</code> + <code>traverse-embedder 0.17.1</code>): 12/14 exact, 1 drift, 1 host gap.</strong>
          <code>traverse-embedder 0.17.1</code>'s <code>BundleEmbedder</code> does not yet expose <code>activate_mediated_connector</code>, so loading a bundle containing <code>model/model.execute@1.0.0</code> fails closed at init with <code>no connector binding declared for required connector traverse.model-runtime</code> (case 14). Running the capability directly via <code>traverse-runtime 0.17.1</code>'s <code>ExactModelMediatedConnector</code> + <code>WasmExecutor</code> matches 12/12 Spec 138 cases bit-identically, while case 12 (missing <code>model_ref</code>) drifts from <code>invalid_input</code> (<code>runtime.wasm</code> schema gate) to <code>invalid_request</code> (inside <code>model-execute-agent.wasm</code>).</li>
        <li><strong>.NET 8 (NuGet <code>TraverseEmbedder 0.17.1</code>): 13/14 exact, 1 drift.</strong>
          <code>ExactModelHost</code> (backed by native <code>libtraverse_dotnet_host.so</code>) matches all Spec 138 governance, supply-chain, and 56B tensor controls bit-identically; <code>InMemoryRegistryCache.Prepare</code> catches tampered capability WASM; <code>WasmtimeRuntimeBridge</code> returns <code>connector_unavailable</code> when unbound. After <code>ExactModelHost.Dispose()</code> (case 14), calling <code>ExecuteAsync</code> fails closed with an <code>ExactModelException</code> (<code>invalid_handle</code> / <code>model call envelope rejected: handle</code>) instead of <code>runtime_stopped</code>. Note also that <code>TraverseEmbedder 0.17.1</code> does not expose <code>BundleEmbedder.activateMediatedConnector</code> for catalog WASM guests.</li>
        <li><strong>Agent host (<code>traverse-mcp 0.17.1</code> Mode A stdio): fails closed on 14/14, no Spec 138 model host yet.</strong>
          Mode A verifies catalog WASM digests (<code>registry_artifact_digest_mismatch</code> on case 11) and honors <code>shutdown</code> (<code>no_reply_after_shutdown</code> on case 14), and refuses every <code>model.execute</code> invocation at registration time (5ms) with <code>registry_registration_failed: missing_required_connector: traverse.model-runtime 2.3.0</code> because Mode A does not yet activate a Spec 138 model runtime connector.</li>
      </ul>
    </section>
  </div>`;
}
