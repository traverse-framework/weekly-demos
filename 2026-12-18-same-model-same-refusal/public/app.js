import { FetchBundleLoader } from "traverse-embedder-web";
import { runModelConformance } from "/hosts/web-core.mjs";
import { STYLES, renderReportBody } from "/hosts/render.mjs";

const styleEl = document.createElement("style");
styleEl.textContent = STYLES;
document.head.appendChild(styleEl);

let currentCompare = null;
let selectedCaseId = "08-package-revoked";

function setStatus(text) {
  const el = document.getElementById("status");
  if (el) el.textContent = text;
}

function mount() {
  const app = document.getElementById("app");
  if (!currentCompare) {
    app.innerHTML = '<div class="wrap"><p id="status">Running browser conformance...</p></div>';
    return;
  }
  app.innerHTML = renderReportBody(currentCompare, { interactive: true, selectedCaseId });
  document.getElementById("runBtn")?.addEventListener("click", runBrowserLeg);
  for (const tr of app.querySelectorAll("tr[data-case-id]")) {
    tr.addEventListener("click", () => {
      selectedCaseId = tr.getAttribute("data-case-id");
      mount();
    });
  }
}

async function loadCompare() {
  const res = await fetch("/api/compare");
  if (res.ok) {
    currentCompare = await res.json();
    mount();
  }
}

async function runBrowserLeg() {
  const btn = document.getElementById("runBtn");
  if (btn) btn.disabled = true;
  document.title = "running";
  setStatus("Running 14 cases in real browser WebAssembly...");
  try {
    const base = window.location.origin;
    const read = async (rel) => {
      const res = await fetch(`${base}/${rel}`);
      if (!res.ok) throw new Error(`fetch ${rel}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    };
    const proof = await runModelConformance({
      read,
      loader: new FetchBundleLoader(base),
      manifestPath: "bundle/app.manifest.json",
      tamperedManifestPath: "bundle-tampered/app.manifest.json",
      platform: "browser",
      hostLabel: `Chromium (${navigator.userAgent.match(/HeadlessChrome\/[\d.]+|Chrome\/[\d.]+/)?.[0] ?? "browser"}, traverse-embedder-web@0.17.1)`,
    });
    const postRes = await fetch("/api/browser-proof", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(proof),
    });
    if (!postRes.ok) throw new Error(`POST /api/browser-proof failed: ${postRes.status}`);
    const okCount = proof.results.filter((r) => r.stage === "completed" && r.output_match).length;
    setStatus(`Browser leg complete: ${proof.results.length} cases (${okCount}/2 controls bit-identical)`);
    document.title = `done (${proof.results.length} cases)`;
    await loadCompare();
  } catch (err) {
    console.error(err);
    setStatus(`Browser error: ${err?.message ?? err}`);
    document.title = `error: ${err?.message ?? err}`;
  } finally {
    const b = document.getElementById("runBtn");
    if (b) b.disabled = false;
  }
}

await loadCompare();
if (window.location.hash === "#auto") {
  await runBrowserLeg();
}
