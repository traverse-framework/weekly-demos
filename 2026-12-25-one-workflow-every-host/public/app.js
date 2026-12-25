import { FetchBundleLoader } from "traverse-embedder-web";
import { runWorkflowSuite } from "/hosts/workflow-core.mjs";

const HOST_ORDER = ["node", "deno", "chromium", "native", "dotnet", "mcp"];
const HOST_LABELS = {
  node: "Node",
  deno: "Deno",
  chromium: "Chromium (Live)",
  native: "Native Rust",
  dotnet: ".NET 8",
  mcp: "traverse-mcp",
};

const SCENARIO_META = [
  { id: "active-approved", label: "1. Active: Approved", sub: "Digit 4 ($400 CAD), 4/4 steps" },
  { id: "active-policy-denied", label: "2. Active: Policy Denied", sub: "Digit 9 ($900 CAD), Step 3 deny" },
  { id: "deprecated-warned", label: "3. Deprecated: Warned", sub: "Status deprecated, audit trail" },
  { id: "revoked-kill-switch", label: "4. Revoked: Kill Switch", sub: "Step 1 fail-closed, 0 downstream" },
];

let state = {
  hosts: {},
  compare: null,
  selectedScenario: "revoked-kill-switch",
};

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function pillFor(rec, hostId) {
  if (!rec) return '<span class="pill pending">Pending</span>';
  if (hostId === "mcp") {
    return rec.requested_package_status === "revoked"
      ? '<span class="pill warn">Fail-closed (no connector)</span>'
      : '<span class="pill warn">Step 1 blocked / Steps 2-4 OK</span>';
  }
  if (rec.outcome === "approved") return '<span class="pill ok">Approved ($400.00)</span>';
  if (rec.outcome === "policy_denied") return '<span class="pill deny">Policy Denied (0 payout)</span>';
  if (rec.outcome === "approved_with_deprecation") return '<span class="pill warn">Approved + Deprecated</span>';
  if (rec.outcome === "killed_at_step1") return '<span class="pill kill">Killed at Step 1 (0 downstream)</span>';
  return `<span class="pill pending">${esc(rec.outcome)}</span>`;
}

function renderTabs() {
  const wrap = document.getElementById("scenario-tabs");
  wrap.innerHTML = SCENARIO_META.map((m) => {
    const active = state.selectedScenario === m.id ? "active" : "";
    return `<button class="ks-tab ${active}" data-sc="${m.id}">
      <div class="ks-tab-title">${esc(m.label)}</div>
      <div class="ks-tab-sub">${esc(m.sub)}</div>
    </button>`;
  }).join("");
  for (const btn of wrap.querySelectorAll("button[data-sc]")) {
    btn.addEventListener("click", () => {
      state.selectedScenario = btn.dataset.sc;
      renderTabs();
      renderTrace();
    });
  }
}

function renderMatrix() {
  const present = HOST_ORDER.filter((h) => Boolean(state.hosts[h]));
  document.getElementById("kpi-hosts").textContent = `${present.length} / 6`;

  const tbody = document.getElementById("matrix-body");
  tbody.innerHTML = HOST_ORDER.map((h) => {
    const p = state.hosts[h];
    const cells = SCENARIO_META.map((m) => {
      const rec = p?.scenarios?.find((s) => s.id === m.id);
      if (!rec) return `<td>${pillFor(null, h)}</td>`;
      const s1 = rec.steps[0];
      const sub = h === "mcp"
        ? `${esc(s1.error_code ?? "-")} | ${rec.downstream_invocations} downstream`
        : s1.tensor_sha256
          ? `56B ${esc(s1.tensor_sha256.slice(0, 10))} | ${rec.steps_executed}/4 steps`
          : `${esc(s1.error_reason ?? "-")} | ${rec.downstream_invocations} downstream`;
      return `<td>${pillFor(rec, h)}<div class="cell-sub">${sub}</div></td>`;
    }).join("");
    const sdk = p ? esc(p.sdk) : "running live in browser...";
    return `<tr>
      <td><div class="host-name">${esc(HOST_LABELS[h])}</div><div class="host-sdk">${sdk}</div></td>
      ${cells}
    </tr>`;
  }).join("");
}

function renderTrace() {
  const ref = state.hosts.chromium ?? state.hosts.node ?? state.hosts.native;
  const rec = ref?.scenarios?.find((s) => s.id === state.selectedScenario);
  if (!rec) return;

  document.getElementById("trace-title").textContent = `Step-by-Step Trace: ${rec.id} (${rec.title})`;
  document.getElementById("trace-desc").textContent =
    `Host shown: ${ref.host}. Steps executed: ${rec.steps_executed}/4. Downstream invocations: ${rec.downstream_invocations}. Elapsed: ${rec.ms}ms.`;
  document.getElementById("trace-pill").innerHTML = pillFor(rec, ref.host_id);

  const grid = document.getElementById("steps-grid");
  grid.innerHTML = rec.steps.map((st) => {
    const cls = !st.executed ? "skipped" : st.status === "ok" ? "ok" : "err";
    const statusLabel = !st.executed ? "SKIPPED" : st.status.toUpperCase();
    let body = "";
    if (st.step === 1) {
      if (st.status === "ok") {
        body = `<div><strong>Digit:</strong> ${st.decoded_digit} (${st.score_millis}/1000)</div>
          <div><strong>56B Tensor:</strong> <code>${esc(st.tensor_sha256?.slice(0, 14))}...</code></div>
          <div><strong>Status:</strong> <code>${esc(st.package_status)}</code></div>` +
          (st.deprecation_warning ? `<div><strong>Warning:</strong> ${esc(st.deprecation_warning)}</div>` : "");
      } else {
        body = `<div><strong>FAILED CLOSED</strong></div>
          <div><strong>Code:</strong> <code>${esc(st.error_code)}</code></div>
          <div><strong>Reason:</strong> <code>${esc(st.error_reason)}</code></div>
          <div>${esc(st.error_message)}</div>`;
      }
    } else if (!st.executed) {
      body = "<div><strong>NOT EXECUTED</strong></div><div>Blast-radius contained: 0 downstream calls reached this capability.</div>";
    } else if (st.step === 2) {
      body = `<div><strong>State:</strong> <code>${esc(st.state)}</code></div>
        <div><strong>Digest:</strong> <code>${esc(st.output_sha256?.slice(0, 14))}...</code></div>`;
    } else if (st.step === 3) {
      body = `<div><strong>Decision:</strong> <code>${esc(st.decision)}</code></div>
        <div><strong>Rule:</strong> <code>${esc(st.matched_rule)}</code></div>
        <div><strong>Resource:</strong> <code>${esc(st.resource_type)}</code></div>`;
    } else {
      body = `<div><strong>Formatted:</strong> <strong>${esc(st.formatted)}</strong></div>
        <div><strong>Digest:</strong> <code>${esc(st.output_sha256?.slice(0, 14))}...</code></div>`;
    }
    return `<div class="step-card ${cls}">
      <div class="step-header">
        <span class="step-num">Step ${st.step}</span>
        <span class="pill ${cls === "ok" ? "ok" : cls === "err" ? "kill" : "pending"}">${statusLabel}</span>
      </div>
      <div class="step-cap">${esc(st.capability)}</div>
      <div class="step-body">${body}</div>
    </div>`;
  }).join("");

  const s1 = rec.steps[0];
  const evPayload = {
    scenario: rec.id,
    host: ref.host,
    package_status: s1.package_status,
    tensor_bytes: s1.tensor_bytes,
    tensor_sha256: s1.tensor_sha256,
    tensor_matches_signed_vector: s1.tensor_matches_signed_vector,
    downstream_invocations: rec.downstream_invocations,
    error_code: s1.error_code,
    error_reason: s1.error_reason,
    model_evidence: s1.model_evidence ?? null,
    host_rights_record: s1.host_rights_record ?? null,
  };
  document.getElementById("evidence-json").textContent = JSON.stringify(evPayload, null, 2);
}

async function fetchProofs() {
  const res = await fetch("/api/proofs", { cache: "no-store" });
  const data = await res.json();
  state.hosts = data.hosts || {};
  state.compare = data.compare || null;
  renderMatrix();
  renderTrace();
}

async function boot() {
  renderTabs();
  await fetchProofs();

  const badge = document.getElementById("live-badge");
  const badgeText = document.getElementById("live-badge-text");
  try {
    const read = async (rel) => {
      const r = await fetch(`/${rel}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`fetch ${rel}: ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    };
    const proof = await runWorkflowSuite({
      read,
      loader: new FetchBundleLoader(window.location.origin),
      manifestPath: "bundle/app.manifest.json",
      platform: "browser",
      hostId: "chromium",
      hostLabel: `Chromium (${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? "Browser"}, traverse-embedder-web@0.17.1)`,
    });

    const postRes = await fetch("/api/browser-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(proof),
    });
    const saved = await postRes.json();
    if (!postRes.ok || !saved.ok) {
      throw new Error(saved.error || "failed to save proof/chromium.json");
    }

    await fetchProofs();
    badge.className = "live-badge ok";
    badgeText.textContent = `Live in Chromium: 4/4 scenarios verified (${saved.hosts.length}/6 hosts saved)`;
    window.__TRAVERSE_DEMO_READY__ = true;
  } catch (err) {
    badge.className = "live-badge err";
    badgeText.textContent = `Chromium run error: ${err?.message ?? err}`;
    console.error(err);
  }
}

boot();
