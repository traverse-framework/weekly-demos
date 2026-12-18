// Captures 3 crisp screenshots of the live dashboard at 1440px wide into docs/screenshots/.
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

mkdirSync("docs/screenshots", { recursive: true });
const chrome = process.env.CHROME || execSync("command -v google-chrome || command -v chromium || command -v chromium-browser", { shell: "/bin/bash" }).toString().trim();
const prof = mkdtempSync(join(tmpdir(), "same-model-shot-"));
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(chrome, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--no-first-run",
  `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "about:blank",
], { stdio: "ignore" });

let targets;
for (let i = 0; i < 50 && !targets; i++) {
  await new Promise((r) => setTimeout(r, 200));
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch {}
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const waiters = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else waiters.forEach((w) => w(d)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 2, mobile: false });
const loaded = new Promise((r) => waiters.push((d) => d.method === "Page.loadEventFired" && r()));
const base = process.env.BASE || "http://127.0.0.1:8783";
await send("Page.navigate", { url: `${base}/` });
await loaded;

for (let i = 0; i < 40; i++) {
  const ready = (await send("Runtime.evaluate", { expression: "!!document.querySelector('#matrix table')", returnByValue: true })).result?.result?.value;
  if (ready) break;
  await new Promise((r) => setTimeout(r, 250));
}
await new Promise((r) => setTimeout(r, 500));

const rect = async (sel) => (await send("Runtime.evaluate", {
  expression: `(() => {
    const els = ${JSON.stringify(sel)}.split(",").map(q => document.querySelector(q)).filter(Boolean);
    const rs = els.map(e => e.getBoundingClientRect());
    const top = Math.min(...rs.map(x => x.top)) + scrollY;
    const bottom = Math.max(...rs.map(x => x.bottom)) + scrollY;
    return JSON.stringify({ top, bottom });
  })()`,
  returnByValue: true,
})).result.result.value;

async function shot(name, sel, pad = 20) {
  const { top, bottom } = JSON.parse(await rect(sel));
  const y = Math.max(0, top - pad);
  const h = Math.max(200, bottom - y + pad);
  const r = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y, width: 1440, height: h, scale: 1 },
  });
  writeFileSync(`docs/screenshots/${name}.png`, Buffer.from(r.result.data, "base64"));
  console.log("wrote", `docs/screenshots/${name}.png`, Math.round(h), "px tall");
}

await shot("01-hero", ".topbar,#hero,#kpi-strip");
await shot("02-matrix", "#matrix");
await shot("03-details", "#details,#honesty");

ws.close();
proc.kill();
await new Promise((r) => setTimeout(r, 500));
try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch {}
process.exit(0);
