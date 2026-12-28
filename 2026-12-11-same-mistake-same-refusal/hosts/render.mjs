// Pure HTML renderer shared by the live page (public/app.js) and the static report (hosts/report.mjs).
// Input: proof/compare.json (+ the pack for input previews). No em dashes anywhere in the copy.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wb = (s) => esc(s).replace(/_/g, "_<wbr>");
const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n) + "..." : s; };
export const SHORT = { node: ["Node", "npm 0.17.1"], deno: ["Deno", "npm 0.17.1"], browser: ["Chromium", "npm 0.17.1, live tab"], "native-rust": ["Rust", "crates.io, Production"], "native-rust-dev": ["Rust", "crates.io, Development"], dotnet: [".NET 8", "NuGet 0.17.1"], "agent-mcp": ["Agent (traverse-mcp)", "release binary"] };
const outShort = (o) => !o ? "" : o.formatted !== undefined ? o.formatted : o.decision !== undefined ? o.decision : o.result_class ?? clip(JSON.stringify(o), 18);
function cellText(c, x) {
  if (!x || x.layer === "missing") return ["not run", ""];
  if (x.status === "pass" && c.kind === "control") return ["ran", outShort(x.output)];
  if (x.status === "over") return ["refused a valid call", x.code ?? x.layer];
  if (x.status === "wrong") return ["ran, wrong output", outShort(x.output)];
  if (x.status === "open") return ["FAILS OPEN", `ran: ${outShort(x.output)}`];
  if (x.status === "noposture") return ["ran unsigned", "no posture option"];
  if (x.layer === "guest") return ["guest refused", outShort(x.output)];
  if (x.layer === "crash") return ["crashed", x.code === "wasm_trap" || /fuel/.test(x.message ?? "") ? "fuel trap" : /exit status 2/.test(x.message ?? "") ? "guest exit 2" : clip(x.code, 22)];
  if (x.layer === "host") return ["host refused", "own JSON.parse"];
  return [x.code ?? "refused", x.stage === "init" ? "at load" : "before guest"];
}
const CLASS = { pass: "ok", open: "open", over: "over", wrong: "open", noposture: "amber", guest: "amber", crash: "amber", host: "grey", missing: "grey", unknown: "grey" };
const rowBadge = (c) => c.kind === "control" ? (c.row.identical ? `<span class="badge b-ok">same on all</span>` : `<span class="badge b-over">refused on ${Object.values(c.cells).filter((x) => x.status === "over").length}</span>`)
  : c.row.fails_open.length ? `<span class="badge b-open">fails open on ${c.row.fails_open.length}</span>`
  : c.row.identical ? `<span class="badge b-ok">identical</span>`
  : c.row.refused_before_guest_everywhere ? `<span class="badge b-amber">refused, ${c.row.codes.length} codes</span>`
  : c.row.refused_everywhere ? `<span class="badge b-amber">refused, mixed layers</span>`
  : `<span class="badge b-amber">differs</span>`;

export function renderReport({ compare, pack, live = false }) {
  const s = compare.summary; const hosts = compare.hosts;
  const M = s.mistakes, K = s.host_runs;
  const fo = s.fails_open_cells;
  const inputOf = Object.fromEntries((pack?.cases ?? []).map((c) => [c.id, c.input_raw ?? `(${c.input_gen?.pad_len?.toLocaleString("en-US")} char ${c.input_gen?.pad_field})`]));
  const tile = (n, d, k) => `<div class="tile t-${k}"><div class="n">${n}</div><div class="d">${d}</div></div>`;
  const hero = `<section id="hero">
    <div class="eyebrow">Traverse v0.17.1 weekly demo · 2026-12-11 · ${K} host runs · real catalog WASM</div>
    <h1>Same mistake, same refusal?</h1>
    <p class="lede">An AI agent will eventually send a bad request: an extra field, a missing amount, a capability that does not exist. The only safe answer is a refusal, and it has to be the <b>same</b> refusal wherever the capability runs, or the agent cannot learn what went wrong. We sent the same ${M} mistakes (plus ${s.controls} valid controls) to the same two catalog capabilities on every Traverse host and checked each answer against what the contract says.</p>
    <div class="tiles">
      ${tile(`${s.identical_all_hosts.length}/${M}`, `mistakes refused <b>identically</b> (same layer, same code) on all ${K} host runs`, s.identical_all_hosts.length === M ? "ok" : "amber")}
      ${tile(`${s.refused_everywhere_any_layer.length}/${M}`, `refused <b>somewhere</b> in the stack on every host (Traverse, the guest, or a crash)`, "amber")}
      ${tile(`${fo.length}`, `cells <b>fail open</b>: the mistake ran and returned normal output${fo.length ? `, all on ${[...new Set(fo.map((f) => SHORT[f.host]?.[0] ?? f.host))].join(", ")}` : ""}`, fo.length ? "open" : "ok")}
      ${tile(`${s.web_trio_identical.length}/${M + s.controls}`, `cases identical across Node, Deno and Chromium (one npm package, three engines)`, s.web_trio_identical.length === M + s.controls ? "ok" : "amber")}
    </div>
    <p class="headline">${esc(s.headline)}</p>
  </section>`;
  const head = `<tr><th class="case">Case (contract rule)</th>${hosts.map((h) => `<th><div>${esc(SHORT[h.key]?.[0] ?? h.key)}</div><div class="sub">${esc(SHORT[h.key]?.[1] ?? "")}</div></th>`).join("")}<th>Row</th></tr>`;
  const rows = compare.cases.map((c) => `<tr class="${c.kind}"><td class="case"><b>${esc(c.id)}</b> ${esc(c.title)}<div class="rule">${esc(c.rule)} · expect: ${c.kind === "control" ? "runs" : `refused before the guest${c.expect.suggested_code ? ` (suggested <code>${esc(c.expect.suggested_code)}</code>)` : ""}`}</div></td>${hosts.map((h) => { const x = c.cells[h.key]; const [a, b] = cellText(c, x); return `<td class="cell c-${CLASS[x?.status] ?? CLASS[x?.layer] ?? "grey"}" title="${esc(clip(x?.message ?? JSON.stringify(x?.output ?? ""), 240))}"><div class="a">${wb(a)}</div><div class="b">${wb(b)}</div></td>`; }).join("")}<td>${rowBadge(c)}</td></tr>`).join("");
  const matrix = `<section id="matrix" class="card">
    <h2>The refusal matrix: ${M} mistakes + ${s.controls} controls × ${K} host runs</h2>
    <p class="muted">Reference = the contract (<code>conformance/refusals.json</code>), not any one host. <span class="k k-ok">green</span> refused by Traverse before the guest ran (or a control ran correctly) · <span class="k k-amber">amber</span> refused only by the guest WASM itself, by a crash, or ran unsigned on a host with no posture setting · <span class="k k-over">violet</span> refused a valid call · <span class="k k-open">red</span> FAILS OPEN · <span class="k k-grey">grey</span> refused by host code outside Traverse. Hover a cell for the exact message.</p>
    <div class="scroll"><table class="matrix">${head}${rows}</table></div>
  </section>`;
  const foCards = fo.map((f) => `<div class="fo"><div class="fo-h"><b>${esc(f.case)}</b> on ${esc(SHORT[f.host]?.[0] ?? f.host)}: ${esc(f.title)}</div><div class="fo-io"><span>sent</span><code>${esc(clip(inputOf[f.case], 120))}</code><span>got</span><code class="deny">${esc(clip(JSON.stringify(f.output), 120))}</code></div></div>`).join("");
  const failopen = `<section id="failopen" class="card"><h2>Where it fails open (${fo.length})</h2>
    <p class="muted">Each of these is a contract-invalid call that ran to completion and handed the caller a normal-looking answer. ${fo.length ? "Note the two <code>$0.00</code> receipts: the guest silently defaulted a missing or mistyped amount." : ""}</p>
    <div class="fo-grid">${foCards || "<p>None.</p>"}</div>
    <p class="muted" style="margin-top:.8rem"><b>Saved only by the guest:</b> ${s.guest_only_cells.length} more cells (m06 maximum, m07 minLength, m09 enum, and m05 on .NET) were refused by the capability's own WASM, not by Traverse. No Traverse host enforced <code>maximum</code>, <code>minLength</code> or <code>enum</code> in this run (the web validator documents its subset as type, required, properties, additionalProperties, items, maxLength); a capability that trusts its contract would run these.</p></section>`;
  // Trace section: one case, every host's raw evidence.
  const m01 = compare.cases.find((c) => c.id === "m01"), m12 = compare.cases.find((c) => c.id === "m12");
  const ev = (c) => hosts.map((h) => { const x = c.cells[h.key]; return `<tr><td>${esc(SHORT[h.key]?.[0])} <span class="sub">${esc(SHORT[h.key]?.[1])}</span></td><td><code>${esc(x?.stage)}</code></td><td><code>${esc(x?.code ?? (x?.output ? "(ran)" : ""))}</code></td><td class="msg">${esc(clip(x?.message ?? JSON.stringify(x?.output ?? ""), 110))}</td><td class="msg">${esc((x?.events ?? []).join(" > "))}</td></tr>`; }).join("");
  const trace = `<section id="trace" class="card"><h2>Evidence: the same call, every host, raw</h2>
    <p class="muted"><b>m01</b>, extra field <code>override: true</code> on <code>formatting.format-currency@1.2.0</code> (contract: <code>additionalProperties: false</code>). One rule, ${m01.row.codes.length} different answers.</p>
    <table class="ev"><tr><th>Host</th><th>Stage</th><th>Code</th><th>Message / output</th><th>Events</th></tr>${ev(m01)}</table>
    <p class="muted" style="margin-top:.8rem"><b>m12</b>, lone surrogate <code>"\\ud800"</code>: every host refuses before the guest, with ${m12.row.codes.length} codes.</p>
    <table class="ev"><tr><th>Host</th><th>Stage</th><th>Code</th><th>Message / output</th><th>Events</th></tr>${ev(m12)}</table></section>`;
  const ph = s.per_host;
  const perHost = hosts.map((h) => { const p = ph[h.key]; return `<tr><td>${esc(SHORT[h.key]?.[0])} <span class="sub">${esc(SHORT[h.key]?.[1])}</span></td><td>${p.mistakes_refused_before_guest}</td><td>${p.mistakes_refused_by_guest_only}</td><td>${p.mistakes_crash}</td><td>${p.mistakes_host_only}</td><td class="${p.mistakes_fail_open ? "deny" : ""}">${p.mistakes_fail_open}</td><td>${p.mistakes_no_posture}</td><td>${p.controls_pass}/${s.controls}</td></tr>`; }).join("");
  const honesty = `<section id="honesty" class="card"><h2>Per host, and what is real</h2>
    <table class="ev"><tr><th>Host run</th><th>Refused by Traverse</th><th>Guest only</th><th>Crash</th><th>Host code</th><th>Fails open</th><th>Ran unsigned</th><th>Controls ok</th></tr>${perHost}</table>
    <ul class="honest">
      <li><b>Real:</b> published packages only, unmodified: npm <code>traverse-embedder-web@0.17.1</code> (Node, Deno, Chromium), crates.io <code>traverse-embedder 0.17.1</code>, NuGet <code>TraverseEmbedder 0.17.1</code>, and the <code>traverse-mcp-v0.17.1</code> release binary. Both capabilities are real catalog WASM (<code>formatting.format-currency@1.2.0</code>, <code>audio.privacy-risk-evaluate@1.1.1</code>), digest-checked against the catalog.</li>
      <li><b>Native Rust Production refuses everything that reaches a guest</b>, valid or not, with <code>contract_violation</code>: catalog artifacts carry no signature it can verify, and the signature check runs before the schema check.</li>
      <li><b>Host glue, labeled:</b> .NET has no bundle loader, so the host builds the runtime.wasm init header and routes <code>id@version</code> or unknown ids to a runtime instance; catalog bytes go through the package's own <code>InMemoryRegistryCache</code> digest gate. The agent host speaks traverse-mcp's own stdio command envelope; it does <b>not</b> speak MCP JSON-RPC (<code>initialize</code> / <code>tools/call</code> are refused with <code>invalid_request</code>). Its m15 code is written by the demo host: after <code>shutdown</code> the server exits and never answers.</li>
      <li><b>Not run:</b> Swift (needs macOS/iOS) and Kotlin (Android library). Not faked.</li>
    </ul></section>`;
  return hero + matrix + failopen + trace + honesty + (live ? "" : `<p class="muted">Static snapshot of the live page. Run it yourself: <code>./run.sh</code></p>`);
}
export const EXTRA_CSS = `
main{max-width:1440px}
:root{--open:#ff5d6c;--ok:#3ecf8e;--amber:#f5b942;--over:#b48cff}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:.7rem;margin:1rem 0}
.tile{background:var(--card);border:1px solid #243056;border-radius:12px;padding:.9rem 1rem}
.tile .n{font-size:2.4rem;font-weight:700;line-height:1.1}.tile .d{color:var(--muted);font-size:.85rem;line-height:1.35}
.t-ok .n{color:var(--ok)}.t-amber .n{color:var(--amber)}.t-open .n{color:var(--open)}
.headline{font-size:1.05rem;border-left:3px solid var(--accent);padding-left:.8rem}
.scroll{overflow-x:auto}
table.matrix{border-collapse:separate;border-spacing:3px;width:100%;font-size:.78rem}
table.matrix th{font-weight:600;text-align:center;font-size:.78rem;padding:.3rem}
table.matrix th .sub,.sub{color:var(--muted);font-weight:400;font-size:.7rem}
td.case{min-width:300px;max-width:360px;font-size:.8rem;line-height:1.3;padding:.3rem .4rem}
td.case .rule{color:var(--muted);font-size:.7rem;margin-top:.15rem}
td.cell{text-align:center;border-radius:6px;padding:.3rem .25rem;min-width:96px;line-height:1.2}
td.cell .a{font-weight:600;word-break:break-word}td.cell .b{font-size:.68rem;opacity:.85;word-break:break-word}
.c-ok{background:rgba(62,207,142,.16);color:#bff3da}.c-amber{background:rgba(245,185,66,.18);color:#ffe2a8}
.c-open{background:rgba(255,93,108,.38);color:#fff;outline:2px solid var(--open)}.c-over{background:rgba(180,140,255,.22);color:#e3d6ff}.c-grey{background:#1d2440;color:#aab}
tr.control td.case{border-left:3px solid var(--ok)}
.badge{display:inline-block;border-radius:999px;padding:.12rem .5rem;font-size:.7rem;white-space:nowrap}
.b-over{background:rgba(180,140,255,.25);color:#e3d6ff}.b-ok{background:rgba(62,207,142,.2);color:#bff3da}.b-amber{background:rgba(245,185,66,.2);color:#ffe2a8}.b-open{background:var(--open);color:#fff}
.k{border-radius:4px;padding:0 .3rem}.k-ok{background:rgba(62,207,142,.2)}.k-amber{background:rgba(245,185,66,.25)}.k-open{background:var(--open);color:#fff}.k-over{background:rgba(180,140,255,.3)}.k-grey{background:#1d2440}
.fo-grid{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}
.fo{border:1px solid var(--open);border-radius:10px;padding:.6rem .7rem;background:rgba(255,93,108,.07)}
.fo-io{display:grid;grid-template-columns:auto 1fr;gap:.2rem .5rem;font-size:.78rem;margin-top:.3rem}.fo-io span{color:var(--muted)}
.fo-io code{word-break:break-all}
table.ev{border-collapse:collapse;width:100%;font-size:.78rem}table.ev th,table.ev td{border-bottom:1px solid #243056;padding:.3rem .4rem;text-align:left;vertical-align:top}
table.ev td.msg{color:var(--muted);word-break:break-word}
ul.honest{color:var(--muted);font-size:.85rem;line-height:1.5}ul.honest b{color:var(--ink)}
code{color:var(--accent)}
`;
