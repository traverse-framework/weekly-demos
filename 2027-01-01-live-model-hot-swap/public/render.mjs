// Shared renderer for the live dashboard and the self-contained static report.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (v, n = 12) => v ? esc(String(v).replace(/^sha256:/, "").slice(0, n)) : "-";
const NAMES = { node: "Node", deno: "Deno", chromium: "Chromium", native: "Native Rust", dotnet: ".NET 8", mcp: "traverse-mcp" };
const ORDER = ["node", "deno", "chromium", "native", "dotnet", "mcp"];
const pct = (v) => v == null ? "-" : (v / 10).toFixed(1) + "%";
const decision = (r) => !r ? "-" : r.status !== "ok" ? "No downstream call" :
  r.downstream?.state === "provisional" ? "Accepted automatically" : "Sent to human review";

function digitSvg(sample) {
  let rects = "";
  sample.pixels.forEach((p, i) => {
    if (p > 12) rects += '<rect x="' + (i % 28) + '" y="' + Math.floor(i / 28) + '" width="1.02" height="1.02" fill="#fff" opacity="' + (p / 255).toFixed(2) + '"/>';
  });
  return '<svg class="digit" viewBox="0 0 28 28" role="img" aria-label="MNIST handwritten digit ' + esc(sample.label) + '"><rect width="28" height="28" fill="#0b1220"/>' + rects + '</svg>';
}

function modelCard(name, data, r) {
  const p = data.models.packages[name];
  return '<div class="model ' + name + '">' +
    '<div class="model-top"><span class="pill">' + name + ' / ' + esc(p.pin.version) + '</span><span class="muted">' + (name === "v1" ? "Deprecated, then revoked" : "Signed replacement") + '</span></div>' +
    '<h3>' + esc(p.label.replace(" (Hugging Face)", "")) + '</h3>' +
    '<div class="source">hf.co/' + esc(p.source.split("@")[0]) + '</div>' +
    '<div class="prediction"><strong>' + esc(r?.digit ?? "-") + '</strong><div><b>' + pct(r?.score_millis) + '</b><span>' + esc(decision(r)) + '</span></div></div>' +
    '<div class="bar"><i style="width:' + ((r?.score_millis ?? 0) / 10) + '%"></i></div>' +
    '<div class="hashes"><span>' + esc(p.pin.rights.license_id) + '</span><span>pin <code>' + short(p.pin.digest) + '</code></span><span>output <code>' + short(r?.tensor_sha256) + '</code></span></div>' +
    '</div>';
}

function cell(data, h, sc) {
  const r = data.hosts[h]?.scenarios.find(x => x.id === sc.id);
  const c = data.compare?.cells?.[h]?.[sc.id];
  if (!r) return '<td class="empty">not run</td>';
  let cls = "", a = "", b = "";
  if (h === "mcp") {
    cls = "gap";
    a = c?.conformant_refusal ? "Model call blocked" : esc(r.status);
    b = r.downstream ? "downstream replay " + (c?.downstream_match ? "matches" : "differs") : "0 downstream calls";
  } else if (!c?.passed) {
    cls = "bad"; a = "Mismatch"; b = esc([...(c?.errors ?? []), ...(c?.differences ?? [])].join(", "));
  } else if (r.status !== "ok") {
    cls = "revoked"; a = "Refused"; b = esc(r.error_reason);
  } else {
    cls = r.selected;
    a = r.selected + " served";
    b = r.registration?.outcome === "rejected" ? "candidate blocked" :
      r.registration?.outcome === "accepted" ? "verified + switched" :
      r.package_status === "deprecated" ? "deprecation recorded" :
      "digit " + r.digit + " / " + pct(r.score_millis);
  }
  return '<td><button class="cell ' + cls + '" data-select="' + esc(sc.id) + '"><b>' + a + '</b><span>' + b + '</span></button></td>';
}

function trace(data, sc, selected) {
  const rows = ORDER.filter(h => data.hosts[h]).map(h => {
    const r = data.hosts[h].scenarios.find(x => x.id === sc.id);
    if (!r) return "";
    const reg = r.registration ? esc(r.registration.package + ": " + r.registration.outcome) + (r.registration.reason ? '<br><code>' + esc(r.registration.reason) + '</code>' : "") : '<span class="muted">none</span>';
    const audit = data.compare?.hosts?.[h]?.audit?.find(a => a.id === sc.id);
    return '<tr><th>' + NAMES[h] + '</th>' +
      '<td>' + (h === "mcp" ? '<span class="muted">not supported</span>' : reg) + '</td>' +
      '<td>' + (r.status === "ok" ? esc(r.model_version) + '<br><code>' + short(r.model_digest) + '</code>' : '<span class="error">' + esc(r.error_code) + '</span><br><code>' + esc(r.error_reason) + '</code>') + '</td>' +
      '<td>' + esc(r.package_status ?? "-") + '</td>' +
      '<td><code>' + short(r.tensor_sha256, 16) + '</code><br><span class="muted">' + (r.status === "ok" ? "digit " + esc(r.digit) + " / " + pct(r.score_millis) : "0 bytes") + '</span></td>' +
      '<td>' + (r.downstream ? esc(r.downstream.state) + '<br><code>' + short(r.downstream.output_sha256, 16) + '</code>' + (h === "mcp" ? '<br><span class="muted">independent replay</span>' : "") : "0 calls") + '</td>' +
      '<td><code>' + short(audit?.entry, 16) + '</code></td></tr>';
  }).join("");
  const ref = data.hosts[data.compare?.reference_host]?.scenarios.find(x => x.id === sc.id);
  return '<div data-trace="' + esc(sc.id) + '"' + (sc.id === selected ? "" : " hidden") + '>' +
    '<div class="trace-head"><h3>' + esc(sc.id.slice(0, 2)) + '. ' + esc(sc.title) + '</h3><span class="muted">Active route: <b>' + esc(ref?.active_route ?? "-") + '</b></span></div>' +
    (ref?.status_reason ? '<div class="notice"><b>Runtime status evidence:</b> ' + esc(ref.status_reason) + '</div>' : "") +
    '<div class="scroll"><table class="detail"><thead><tr><th>Host</th><th>Registration</th><th>Model evidence / error</th><th>Status</th><th>56-byte output SHA-256</th><th>Downstream WASM</th><th>Audit chain</th></tr></thead><tbody>' +
    rows + '</tbody></table></div></div>';
}

export function renderPage(data, opts = {}) {
  const { spec, compare: c, hosts } = data;
  if (!c) return '<section class="panel"><h1>Live model hot-swap</h1><p>No results yet. Run ./run.sh.</p></section>';
  const refHost = c.reference_host;
  const get = id => hosts[refHost]?.scenarios.find(s => s.id === id);
  const selected = opts.selected ?? "06-cutover";
  const sample = data.models.samples[0];
  const mcp = c.hosts.mcp;
  const matching = c.model_hosts.filter(h => c.hosts[h].passed === c.hosts[h].total).length;

  let html = '<section id="hero"><div class="topline"><span class="eyebrow">TRAVERSE v0.17.1 / WEEKLY DEMO / 2027-01-01</span><span id="live-badge" class="badge">' +
    esc(opts.badge ?? (opts.live ? "Connecting..." : "Static report of recorded runs")) + '</span></div>' +
    '<div class="hero-title"><div><h1>Upgrade a signed AI model<br>without interrupting service.</h1>' +
    '<p class="subtitle">Retire a deprecated Hugging Face model, reject unsafe replacements, and move every running host to a verified successor. The contract and application WASM stay the same.</p></div>' +
    '<div class="actions">' + (opts.live ? '<button id="rerun" class="primary">Run live in this browser</button><a href="/docs/report.html">Static report</a>' : '<span class="muted">Self-contained HTML</span>') + '</div></div>' +
    '<div class="swap"><div class="input-card">' + digitSvg(sample) + '<b>Same input</b><span>HF MNIST test #' + esc(sample.row) + '</span><span>True digit: ' + esc(sample.label) + '</span></div>' +
    modelCard("v1", data, get("01-baseline")) + '<div class="arrow">&#8594;</div>' + modelCard("v2", data, get("06-cutover")) + '</div>' +
    '<div class="kpis">' +
    kpi(matching + " / " + 5, "model hosts match every phase") +
    kpi(c.totals.successful_served_requests + " / " + c.totals.served_requests, "routed requests served across the upgrade") +
    kpi(String(c.totals.rejected_registrations), "unsafe registrations refused") +
    kpi(String(c.totals.revoked_downstream_calls), "downstream calls after revoked v1 refusals") +
    '</div></section>';

  html += '<section id="matrix" class="panel"><div class="panel-head"><div><h2>Cross-host upgrade matrix</h2><p class="muted">One running host instance per runtime, from initial v1 through final v2. Select any cell to inspect its trace.</p></div><span class="badge">' +
    c.total_passed + " / " + c.total_cells + ' checks passed</span></div><div class="scroll"><table class="matrix"><thead><tr><th>Phase</th>' +
    ORDER.map(h => '<th>' + NAMES[h] + '</th>').join("") + '</tr></thead><tbody>' +
    spec.scenarios.map((sc, i) => '<tr><th><span class="num">' + (i + 1) + '</span>' + esc(sc.short) + '</th>' + ORDER.map(h => cell(data, h, sc)).join("") + '</tr>').join("") +
    '</tbody></table></div></section>';

  html += '<section id="trace" class="panel"><div class="panel-head"><div><h2>Audit trace across hosts</h2><p class="muted">' + esc(c.audit_note) + '</p></div></div><div class="tabs">' +
    spec.scenarios.map((sc, i) => '<button data-tab="' + esc(sc.id) + '" data-select="' + esc(sc.id) + '" class="' + (sc.id === selected ? "selected" : "") + '">' + (i + 1) + '. ' + esc(sc.short) + '</button>').join("") +
    '</div>' + spec.scenarios.map(sc => trace(data, sc, selected)).join("") +
    '<div class="audit-list">' + c.model_hosts.map(h => '<div><span>' + NAMES[h] + '</span><code>' + esc(c.hosts[h].audit_head.slice(0, 24)) + '</code></div>').join("") + '</div></section>';

  html += '<section id="notes" class="panel"><h2>Execution paths and honest gaps</h2><div class="scroll"><table class="detail"><thead><tr><th>Host</th><th>SDK</th><th>Execution path</th></tr></thead><tbody>' +
    ORDER.filter(h => hosts[h]).map(h => '<tr><th>' + NAMES[h] + '</th><td>' + esc(hosts[h].sdk) + '</td><td>' + esc(hosts[h].execution_path) + '</td></tr>').join("") +
    '</tbody></table></div><ul class="notes">' +
    '<li>Traverse verifies signatures, pins, rights and revocation. The demo application performs routing, stores replacement metadata and reads the deprecation record. All model pins are provisioned when each host starts.</li>' +
    '<li>Continuity is measured as sequential requests on one host instance. It is not a concurrent load test. Preparing v2 takes time before the route changes; the previous verified model remains the active route until preparation succeeds.</li>' +
    '<li>traverse-mcp cannot execute either model' + (mcp ? " (" + mcp.conformant_refusals + " blocked calls)" : "") + '. Its downstream classification results are independent replays of Node outputs.</li>' +
    '<li>The signing key is a throwaway demo key. Only its public key is distributed. The two models come from different Hugging Face publishers and demonstrate migration, not a general accuracy benchmark.</li>' +
    '</ul></section>';
  return html;
}

function kpi(value, label) {
  return '<div class="kpi"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>';
}

export const CSS = [
"*{box-sizing:border-box}body{margin:0;background:#08101e;color:#e8eef8;font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif}",
".page{max-width:1380px;margin:0 auto;padding:24px}h1,h2,h3,p{margin:0}code{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;color:#c4d2e8}",
"#hero{padding:28px;border:1px solid #22314a;border-radius:18px;background:radial-gradient(circle at 90% 0%,#173a55 0,transparent 42%),linear-gradient(135deg,#101d32,#0c1628);margin-bottom:24px}",
".topline,.hero-title,.panel-head,.model-top,.trace-head{display:flex;justify-content:space-between;align-items:center;gap:16px}",
".eyebrow{font-size:12px;letter-spacing:.12em;font-weight:700;color:#67d7ef}.badge{border:1px solid #31506a;background:#10263a;color:#bcecf6;border-radius:99px;padding:6px 12px;font-size:12px;white-space:nowrap}",
".hero-title{margin:18px 0 24px}h1{font-size:44px;line-height:1.06;letter-spacing:-.035em}.subtitle{max-width:820px;color:#b5c3d8;font-size:16px;margin-top:14px}",
".actions{display:flex;flex-direction:column;gap:10px;align-items:center}a{color:#7ddcf0;font-size:13px}button{font:inherit;cursor:pointer}",
".primary{background:#65d9ed;color:#06202a;border:0;border-radius:9px;padding:11px 17px;font-weight:700}.primary:disabled{opacity:.55;cursor:wait}",
".swap{display:grid;grid-template-columns:150px 1fr 36px 1fr;gap:14px;align-items:center}.input-card{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;color:#aebdd1}.input-card b{color:#fff;font-size:14px;margin-top:6px}",
".digit{width:116px;height:116px;border-radius:12px;border:1px solid #30415d}.model{padding:18px;border-radius:13px;background:#0c1728;border:1px solid #33435d}.model.v2{border-color:#268c80;background:linear-gradient(140deg,#0d292d,#0c1728)}",
".pill{font-size:12px;font-weight:800;padding:3px 9px;border-radius:6px}.v1 .pill{background:#46351b;color:#ffd58a}.v2 .pill{background:#164d46;color:#8ff0d4}.model-top .muted{font-size:12px}",
".model h3{font-size:21px;margin-top:10px}.source{color:#91a3bc;font-size:12px;margin-top:2px}.prediction{display:flex;align-items:center;gap:16px;margin:12px 0 10px}.prediction strong{font-size:38px;line-height:1}.prediction div{display:flex;flex-direction:column}.prediction b{font-size:17px}.prediction span{color:#b5c3d8;font-size:13px}",
".bar{height:6px;background:#25334a;border-radius:9px;overflow:hidden}.bar i{display:block;height:100%;background:#e9b95f}.v2 .bar i{background:#4edbb5}.hashes{display:flex;flex-wrap:wrap;gap:14px;margin-top:12px;color:#aebdd1;font-size:12px}",
".arrow{text-align:center;font-size:32px;color:#67d7ef}.muted{color:#98a9c0}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:20px}.kpi{padding:14px 16px;background:#0a1424;border:1px solid #253650;border-radius:11px}.kpi strong{display:block;font-size:29px;letter-spacing:-.02em}.kpi span{color:#aebdd1;font-size:12px}",
".panel{background:#0d1728;border:1px solid #22314a;border-radius:16px;padding:24px;margin-bottom:24px}.panel-head{margin-bottom:16px}h2{font-size:24px;letter-spacing:-.02em;margin-bottom:4px}.scroll{overflow-x:auto}",
"table{width:100%;border-collapse:separate;border-spacing:0}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #1e2c42;vertical-align:middle}thead th{font-size:12px;color:#a7b7cc;text-transform:uppercase;letter-spacing:.04em;padding-bottom:10px}tbody th{font-size:13px;font-weight:650;white-space:nowrap}",
".matrix td{padding:4px}.num{display:inline-block;width:25px;color:#7186a3}.cell{width:100%;min-width:125px;text-align:left;border:1px solid transparent;border-radius:7px;padding:6px 10px;color:#e8eef8;display:flex;flex-direction:column}.cell b{font-size:12px}.cell span{font-size:11px;opacity:.85}",
".cell.v1{background:#332b1d;color:#ffe0a6}.cell.v2{background:#123c37;color:#9af2d5}.cell.revoked{background:#3e2030;color:#ffb4c4}.cell.gap{background:#242b3c;color:#b8c2d4}.cell.bad{background:#8d1d32;color:white}.empty{color:#7186a3}",
".tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px}.tabs button{background:#132138;border:1px solid #293b55;color:#bdcae0;border-radius:7px;padding:6px 9px;font-size:12px}.tabs button.selected{background:#65d9ed;color:#06202a;border-color:#65d9ed;font-weight:700}",
".trace-head h3{font-size:18px}.notice{margin-top:10px;padding:10px 12px;background:#132138;border-radius:8px;font-size:13px;overflow-wrap:anywhere}.detail{margin-top:12px}.detail td{font-size:12px;padding:11px 8px;vertical-align:top}.detail th{vertical-align:top}.detail tbody th{padding-top:11px}.error{color:#ff9faf}",
".audit-list{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:16px}.audit-list div{background:#132138;padding:10px;border-radius:8px}.audit-list span{display:block;font-size:11px;color:#a7b7cc;margin-bottom:3px}.audit-list code{font-size:11px}",
".notes{color:#b5c3d8;padding-left:20px;margin:16px 0 0}.notes li{margin:7px 0}.notes li::marker{color:#67d7ef}",
"@media(max-width:850px){.page{padding:12px}h1{font-size:32px}.hero-title{align-items:flex-start;flex-direction:column}.swap{grid-template-columns:1fr}.arrow{transform:rotate(90deg)}.kpis{grid-template-columns:1fr 1fr}.audit-list{grid-template-columns:1fr}.topline{align-items:flex-start;flex-direction:column}}"
].join("\n");
