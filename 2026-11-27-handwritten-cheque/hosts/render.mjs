// Pure HTML renderer shared by the live page (public/app.js) and the static report (hosts/report.mjs).
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = (h) => (h ? String(h).replace("sha256:", "").slice(0, 8) : "-");
const pill = (t, k) => `<span class="pill p-${k}">${esc(t)}</span>`;
const LABEL = { node: "Node 22<br><small>NodeFsBundleLoader</small>", deno: "Deno 2.9<br><small>FetchBundleLoader, web Worker</small>", browser: "Chromium (headless)<br><small>this page, FetchBundleLoader</small>", "agent-mcp": "traverse-mcp 0.17.1<br><small>native wasmtime, agent host</small>" };

// 8x8 handwritten digit (values 0..16) from the model input frame (16-byte header + 64 f32)
function digitPixels(frameHex) {
  const b = new Uint8Array(frameHex.match(/../g).map((p) => parseInt(p, 16))); const dv = new DataView(b.buffer);
  let cells = ""; for (let i = 0; i < 64; i++) cells += `<i style="opacity:${(dv.getFloat32(16 + 4 * i, true) / 16).toFixed(2)}"></i>`;
  return `<div class="px">${cells}</div>`;
}

export function renderReport({ proofs, compare, vector, live = false }) {
  const node = proofs.node; const hosts = Object.keys(proofs);
  const cheque = (c) => {
    const ok = c.decision === "allow";
    const digits = c.digits.map((d, i) => `<div class="dg">${digitPixels(vector.cases[d.written].input_frame_hex)}
      <div class="rd ${d.state === "provisional" ? "good" : "bad"}">read <b>${d.read}</b></div><div class="mono dim">${(d.score_millis / 10).toFixed(1)}% sure</div>
      ${pill(d.state === "provisional" ? "confident" : "unsure", d.state === "provisional" ? "ok" : "warn")}</div>`).join("");
    return `<div class="card chq ${ok ? "chq-ok" : "chq-hold"}">
      <div class="chq-top"><span class="mono dim">${esc(c.id)}</span><span>Pay to <b>${esc(c.payee)}</b></span></div>
      <div class="chq-digits"><span class="dollar">$</span>${digits}</div>
      <div class="verdict">${ok ? `<div class="big good">Deposited ${esc(c.formatted)} CAD</div><div class="dim">core.authorize: allow (${esc(c.rule)}), obligation: ${esc(c.obligations.map((o) => o.type).join(", "))}</div>`
        : `<div class="big bad">Held for a human</div><div class="dim">The model alone would have deposited <b class="bad">${esc(c.formatted)}</b>. The cheque says <b>$${esc(c.written)}</b>. core.authorize: deny (${esc(c.rule)})</div>`}</div></div>`;
  };
  const chain = (c) => `<table><thead><tr><th>#</th><th>step</th><th>catalog capability</th><th>result</th><th>input</th><th>output</th></tr></thead><tbody>${c.steps.map((s, i) => {
    const o = s.output ?? {}; const res = s.read ? `read ${s.read.label} (${s.read.score_millis}&permil;)${s.frame_matches_signed_vector ? " frame = signed vector" : ""}` : o.state ? `${o.state}: ${o.reason}` : o.decision ? `${o.decision}: ${(o.matched_rules ?? []).map((r) => r.rule_id).join(",")}` : o.formatted ? `"${o.formatted}"` : esc(s.error?.code);
    return `<tr><td>${i + 1}</td><td>${esc(s.step)}</td><td><code>${esc(s.capability)}</code></td><td>${res}</td><td class="mono">${short(s.input_sha256)}</td><td class="mono">${short(s.output_sha256)}</td></tr>`; }).join("")}</tbody></table>`;
  const outcomeRows = node.cheques.map((c) => `<tr><td><code>${esc(c.id)}</code> $${esc(c.written)}</td>${hosts.map((h) => { const x = proofs[h].cheques.find((y) => y.id === c.id);
    return `<td>${pill(x.decision, x.decision === "allow" ? "ok" : "deny")} ${esc(x.formatted)}<div class="mono dim">${esc(x.rule)}</div></td>`; }).join("")}</tr>`).join("");
  const fsRows = Object.entries(compare.freestyle).map(([label, r]) => `<tr><td>${esc(label)}</td>${hosts.map((h) => r[h] ? `<td>${pill(r[h].failed_closed ? "blocked" : "OPEN", r[h].failed_closed ? "deny" : "warn")} <span class="mono">${esc(r[h].code)}</span></td>` : `<td class="dim">not run</td>`).join("")}</tr>`).join("");
  const nat = compare.native_vs_node;
  return `
<p class="eyebrow">Friday demo · 2026-11-27 · Traverse v0.17.1 · npm traverse-embedder-web@0.17.1 · runtime.wasm ${short(compare.runtime_wasm)} · traverse-mcp 0.17.1</p>
<h1>A handwritten cheque, read by a signed model, approved by policy</h1>
<p class="lede">Mobile cheque deposit fails when the model misreads one digit and nobody notices. Here four catalog capabilities run as one governed chain:
a signed digits model reads each handwritten digit, a confidence policy checks every read, an authorization policy decides, and the amount is formatted.
When the model is unsure (or confidently wrong), the cheque is held, not deposited. Same contracts, same WASM, same answers on ${hosts.length} hosts.</p>
<section class="two" id="hero">${node.cheques.map(cheque).join("")}</section>
<section class="card" id="chain"><h2>The chain: 4 catalog capabilities, one trace</h2>
<div class="flow"><span>model.execute@1.0.0<small>signed digits ONNX</small></span><b>&rarr;</b><span>classification.outcome-resolve@1.1.0<small>950&permil; minimum</small></span><b>&rarr;</b><span>core.authorize@1.2.0<small>mobile-deposit-v1</small></span><b>&rarr;</b><span>formatting.format-currency@1.2.0<small>CAD, en-US</small></span></div>
${node.cheques.map((c) => `<h3>${esc(c.id)} ($${esc(c.written)})</h3>${chain(c)}`).join("")}
<p class="muted">Input and output columns are sha256 of the canonical JSON (first 8 hex). Host glue, all visible in <code>hosts/cheque-core.mjs</code>: slice the cheque into digit frames, softmax the model's 10 logits into a label and score, join the digits into an amount.</p></section>
<section class="card" id="hosts"><h2>Same outcome on every host</h2>
<p class="muted">Web hosts identical step by step (inputs, outputs, digests): <b class="${compare.web_hosts_identical ? "good" : "bad"}">${compare.web_hosts_identical}</b> ·
model frames equal the signed conformance vector: <b class="good">${Object.entries(compare.model_frames_equal_signed_vector).map(([h, v]) => `${h} ${v}`).join(", ")}</b>
${nat ? ` · native agent host: ${nat.pure_steps_compared} policy steps, all digests equal Node: <b class="${nat.all_match ? "good" : "bad"}">${nat.all_match}</b>` : ""}</p>
<table><thead><tr><th>cheque</th>${hosts.map((h) => `<th>${LABEL[h] ?? h}</th>`).join("")}</tr></thead><tbody>${outcomeRows}</tbody></table>
<h3>Same WASM bytes</h3><table><thead><tr><th>capability</th><th>sha256</th><th>= catalog digest</th><th>in native agent cache</th></tr></thead><tbody>
${compare.wasm.map((w) => `<tr><td><code>${esc(w.capability)}</code></td><td class="mono">${short(w.bundle)}</td><td>${w.catalog_match ? pill("yes", "ok") : pill("no", "deny")}</td><td>${w.in_native_cache ? pill("yes", "ok") : pill("no", "warn")}</td></tr>`).join("")}
<tr><td>signed model package</td><td class="mono">${short(compare.model_package_digest)}</td><td colspan="2" class="dim">traverse.digits-onnx@1.0.0, model.wasm ${short(compare.model_wasm)}</td></tr></tbody></table></section>
<section class="card" id="freestyle"><h2>Freestyle fails closed</h2><p class="muted">An agent tries to skip or swap a step.</p>
<table><thead><tr><th>attempt</th>${hosts.map((h) => `<th>${LABEL[h] ?? h}</th>`).join("")}</tr></thead><tbody>${fsRows}</tbody></table>
${proofs["agent-mcp"] ? `<p class="muted">The native agent host cannot run the model step at all: <span class="mono">${esc(proofs["agent-mcp"].model_execute_probe?.error?.message)}</span> (it has no model-runtime connector), so it is not in the model rows.</p>` : ""}</section>
<section class="card" id="notes"><h2>Honest notes</h2><ul class="muted">
<li>Digit images are real handwritten digits (UCI Optical Recognition of Handwritten Digits, CC BY 4.0) taken from the signed conformance vector; a "cheque" here is a sequence of those images, not a scanned cheque.</li>
<li>The signed digits package uses the Traverse test signing key (public key only, no production trust).</li>
<li>No amount limit in the policy. Read state is passed as the resource type.</li>
<li>The native agent host runs the three policy steps; the model step there needs a model-runtime connector it does not have.</li></ul></section>
<p class="muted mono">${live ? "live page" : "static report"} · rendered from proof/*.json · ${esc(compare.generated_at)}</p>`;
}

export const EXTRA_CSS = `
table{width:100%;border-collapse:collapse;font-size:13px}td,th{border-bottom:1px solid #2a3140;padding:6px 8px;text-align:left;vertical-align:top}th small{color:var(--muted);font-weight:400}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600}.p-ok{background:#16382a;color:#7fe0a8}.p-deny{background:#4a1d22;color:#ff8f8f}.p-warn{background:#41361a;color:#f0cf6a}
.mono{font-family:ui-monospace,Menlo,monospace;font-size:12px}.dim{color:var(--muted)}.good{color:#7fe0a8}.bad{color:#ff8f8f}.big{font-size:1.6rem;font-weight:700}
.two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}@media(max-width:900px){.two{grid-template-columns:1fr}}
.chq{background:linear-gradient(180deg,#f6f1e3,#ebe3cc);color:#1d1d1d;border:2px solid #c9bd99}.chq .dim{color:#5b5545}.chq .mono.dim{color:#6b6450}
.chq-ok{box-shadow:0 0 0 3px #3dd68c}.chq-hold{box-shadow:0 0 0 3px #ff6b7a}.chq .good{color:#11804a}.chq .bad{color:#b3202f}
.chq-top{display:flex;justify-content:space-between;font-size:.9rem;margin-bottom:.6rem}.chq-digits{display:flex;align-items:flex-start;gap:.8rem;margin:.4rem 0 .8rem}
.dollar{font-size:2.6rem;font-family:Georgia,serif;margin-top:.6rem}.dg{text-align:center;font-size:.85rem}.rd{font-size:1rem;margin-top:.3rem}
.px{display:grid;grid-template-columns:repeat(8,9px);grid-auto-rows:9px;background:#fffdf6;border:1px solid #cfc4a5;padding:3px}.px i{background:#1a2a6b;display:block}
.verdict{border-top:1px dashed #b9ad8a;padding-top:.6rem}.flow{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.4rem 0 .8rem}
.flow span{background:#1d2747;border:1px solid #355;border-radius:8px;padding:.4rem .6rem;font-family:ui-monospace,monospace;font-size:12px}.flow small{display:block;color:var(--muted);font-family:ui-sans-serif}
h3{font-size:.9rem;margin:1rem 0 .3rem;color:var(--accent)}`;
