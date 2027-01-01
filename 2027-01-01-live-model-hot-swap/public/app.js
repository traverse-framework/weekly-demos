import { renderPage } from "/public/render.mjs";
import { FetchBundleLoader } from "traverse-embedder-web";
import { runHotSwap } from "/hosts/hotswap-core.mjs";

const main = document.querySelector("main");
let data = null;
let selected = "06-cutover";
let badge = "Loading...";
let running = false;

function draw() {
  const y = window.scrollY;
  main.innerHTML = renderPage(data, { live: true, selected, badge });
  const b = document.querySelector("#rerun");
  if (b) b.disabled = running;
  window.scrollTo(0, y);
}
async function load() {
  const r = await fetch("/api/view");
  if (!r.ok) throw new Error("Could not load proof data: " + r.status);
  data = await r.json();
  draw();
}
async function run() {
  if (running) return;
  running = true;
  window.__TRAVERSE_DEMO_READY__ = false;
  badge = "Running live in this browser...";
  draw();
  try {
    const proof = await runHotSwap({
      read: async rel => {
        const r = await fetch("/" + rel);
        if (!r.ok) throw new Error(rel + ": " + r.status);
        return new Uint8Array(await r.arrayBuffer());
      },
      loader: new FetchBundleLoader(window.location.origin),
      manifestPath: "bundle/app.manifest.json",
      platform: "browser",
      hostId: "chromium",
      hostLabel: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]?.replace("Chrome/", "Chromium ") ?? "Browser",
      onScenario: s => {
        const b = document.querySelector("#live-badge");
        if (b) b.textContent = "Running live: " + s.title;
      },
    });
    const r = await fetch("/api/browser-proof", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(proof) });
    const saved = await r.json();
    if (!r.ok || !saved.ok) throw new Error(saved.error || "Could not save browser proof");
    badge = "Live browser run: " + saved.passed + "/" + saved.total + " phases passed";
    await load();
  } catch (e) {
    console.error(e);
    badge = "Browser run failed: " + (e.message ?? e);
    window.__TRAVERSE_DEMO_ERROR__ = String(e.message ?? e);
  } finally {
    running = false;
    draw();
    window.__TRAVERSE_DEMO_READY__ = true;
  }
}

main.addEventListener("click", e => {
  if (e.target.closest("#rerun")) { run(); return; }
  const t = e.target.closest("[data-select]");
  if (!t) return;
  selected = t.dataset.select;
  document.querySelectorAll("[data-trace]").forEach(x => x.hidden = x.dataset.trace !== selected);
  document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("selected", x.dataset.tab === selected));
  if (t.classList.contains("cell")) document.querySelector("#trace").scrollIntoView({ behavior: "smooth" });
});

await load();
badge = "Recorded results; ready to run live";
draw();
if (!new URLSearchParams(location.search).has("recorded")) await run();
else window.__TRAVERSE_DEMO_READY__ = true;
