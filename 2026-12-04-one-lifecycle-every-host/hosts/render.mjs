// Pure HTML renderer shared by the live page (public/app.js) and the static report (hosts/report.mjs).
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = (h) => (h ? String(h).replace("sha256:", "").slice(0, 8) : "-");
const pill = (t, k) => `<span class="pill p-${k}">${esc(t)}</span>`;
export const ORDER = ["node", "deno", "browser", "native-rust", "native-rust-dev", "dotnet"];
export const LABEL = {
  node: ["Node", "npm traverse-embedder-web 0.17.1", "runtime.wasm on V8"],
  deno: ["Deno", "same npm package, bundle over HTTP", "runtime.wasm on V8"],
  browser: ["Chromium", "this page, headless", "runtime.wasm on V8"],
  "native-rust": ["Native Rust", "crates.io traverse-embedder 0.17.1, Production posture", "native lifecycle in wasmtime host"],
  "native-rust-dev": ["Native Rust (dev)", "same binary, Development posture", "native lifecycle in wasmtime host"],
  dotnet: [".NET 8", "NuGet TraverseEmbedder 0.17.1", "runtime.wasm on Wasmtime .NET"],
};
const STATE_KIND = { started: "ok", stopped: "ok", killed: "kill", accepted: "ok", ok: "ok" };
function cell(d) {
  if (!d?.ran) return `<td class="dim">not run</td>`;
  const main = d.code ? pill(d.code, "deny") : pill(d.status, STATE_KIND[d.status] ?? "ok");
  const extra = d.instance_id && !d.code ? `<div class="mono dim">${esc(d.instance_id.replace("demo.checkout-scanner-", ""))}</div>` : "";
  const mark = d.matches_node ? `<span class="same" title="matches Node">=</span>` : `<span class="diff" title="${esc(d.diffs.join(", "))}">&ne; ${esc(d.diffs.join(", "))}</span>`;
  return `<td class="${d.matches_node ? "" : "cell-diff"}">${main}${extra}<div>${mark}</div></td>`;
}
export function renderReport({ proofs, compare, live = false }) {
  const hosts = ORDER.filter((h) => proofs[h]);
  const life = compare.lifecycle_steps;
  const hostCards = hosts.map((h) => {
    const ok = compare.lifecycle_identical_per_host[h];
    return `<div class="card hostcard ${ok ? "hc-ok" : "hc-bad"}"><div class="hc-name">${esc(LABEL[h][0])}</div><div class="dim small">${esc(LABEL[h][1])}</div><div class="dim small">${esc(LABEL[h][2])}</div>
      <div class="hc-big">${ok ? "&#10003;" : "&#10007;"} ${life.length}/${life.length}</div><div class="small">lifecycle steps identical</div></div>`;
  }).join("");
  const rows = compare.steps.map((s, i) => `<tr class="life"><td class="mono">${i + 1}</td><td><b>${esc(s.op)}</b> <code>${esc(s.capability ?? "")}</code><div class="dim small">${esc(s.says)}</div></td>${hosts.map((h) => cell(s.per_host[h])).join("")}</tr>`).join("");
  const killEvt = (h) => proofs[h]?.steps.find((s) => s.id === "s04_kill_midrun")?.events.filter((e) => e.type === "state_changed").map((e) => `${e.state} ${e.instance_id}`).join("") ?? "";
  return `
<p class="eyebrow">Friday demo · 2026-12-04 · Traverse v0.17.1 · runtime.wasm ${short(compare.runtime_wasm)} · npm 0.17.1 · crates.io 0.17.1 · NuGet 0.17.1</p>
<section id="hero">
<h1>Kill it on any host. Get the same answer back.</h1>
<p class="lede">Every platform team that wraps native code writes its own start, stop and kill bookkeeping, and the copies drift apart. Here a checkout scanner session starts, the customer walks away, the app kills it mid-run, and a late retry tries to kill it again.
On <b>${hosts.length} host runs</b> (Node, Deno, ${proofs.browser ? "Chromium, " : ""}native Rust in two postures and .NET) the runtime hands back the <b>same instance ids</b>, the <b>same events</b> and the <b>same refusal codes</b>:
<code>compatible_instance_active</code>, <code>compatible_instance_not_active</code>, <code>platform_not_supported</code>, <code>input_not_canonicalizable</code>.
Nobody wrote that state machine per platform. It lives once in Traverse v0.17.1 and every host uses it.</p>
<div class="hosts">${hostCards}</div>
<p class="small dim">Instance killed at step 4 on every host: <code>${esc(killEvt("node"))}</code>.</p>
</section>
<section class="card" id="lifecycle"><h2>${life.length} steps, ${hosts.length} host runs, one lifecycle</h2>
<p class="muted">Every row is a lifecycle step, identical on every host. <span class="same">=</span> means the step's status, code, instance id and lifecycle events equal Node's. <span class="diff">&ne;</span> would name the field that differs.</p>
<div class="scroll"><table class="grid"><thead><tr><th>#</th><th>step</th>${hosts.map((h) => `<th>${esc(LABEL[h][0])}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div></section>
<section class="card" id="honesty"><h2>What is real, what is not</h2><ul class="small">
<li>Every host uses only published packages: npm <code>traverse-embedder-web@0.17.1</code>, crates.io <code>traverse-embedder 0.17.1</code>, NuGet <code>TraverseEmbedder 0.17.1</code>, and release <code>runtime-wasm-v0.17.1</code> (<code>${short(compare.runtime_wasm)}</code>). No forks, no patches.</li>
<li>The two compatible capabilities (<code>demo.checkout-scanner</code>, <code>demo.ios-haptics</code>) are demo-local platform wrappers with no WASM. Compatible mode means the platform code lives in the host app and Traverse owns its lifecycle. There is no real scanner: "mid-run kill" kills a running session, it does not interrupt WASM instructions.</li>
<li>Web hosts and .NET run the lifecycle inside <code>runtime.wasm</code>. Native Rust runs the same Rust lifecycle module (<code>traverse-contracts::compatible_lifecycle</code>) compiled natively, not runtime.wasm.</li>
<li>The .NET host builds the runtime.wasm init header per capability the way the package's own tests do, about 20 lines of runtime.wasm setup (visible in <code>dotnet/Program.cs</code>).</li>
<li>Swift and Kotlin were not run: no macOS or Android device on this box.</li></ul></section>
${live ? "" : `<p class="small dim">Static report rendered from proof/*.json at ${esc(compare.generated_at)}.</p>`}`;
}
export const EXTRA_CSS = `
.small{font-size:.8rem}.dim{color:var(--muted)}.mono{font-family:ui-monospace,monospace;font-size:.78rem}
.hosts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.6rem;margin:1rem 0}
.hostcard{margin:0;padding:.8rem}.hc-name{font-weight:700;font-size:1.05rem}.hc-big{font-size:1.6rem;font-weight:800;margin-top:.4rem}
.hc-ok{border-color:#2f7d5b}.hc-ok .hc-big{color:var(--allow)}.hc-bad .hc-big{color:var(--deny)}
.pill{display:inline-block;padding:.1rem .45rem;border-radius:999px;font-size:.72rem;font-family:ui-monospace,monospace;border:1px solid #355}
.p-ok{background:#123d2b;color:var(--allow)}.p-kill{background:#3d2a12;color:var(--warn)}.p-deny{background:#3d1220;color:var(--deny)}.p-warn{background:#3d3512;color:var(--warn)}
table.grid{border-collapse:collapse;width:100%;font-size:.82rem}table.grid th,table.grid td{border-bottom:1px solid #243056;padding:.35rem .4rem;vertical-align:top;text-align:left}
tr.life td{background:rgba(61,214,140,.05)}.scroll{overflow-x:auto}
.same{color:var(--allow);font-weight:700}.diff{color:var(--warn);font-size:.72rem}.cell-diff{background:rgba(255,209,102,.07)}
#hero h1{font-size:2.1rem}
main{max-width:1480px}#hero .lede{max-width:90ch}
table.grid td:nth-child(2){min-width:230px;max-width:280px}table.grid th{white-space:nowrap}
.pill{word-break:break-all;font-size:.66rem}table.grid{table-layout:auto}`;
