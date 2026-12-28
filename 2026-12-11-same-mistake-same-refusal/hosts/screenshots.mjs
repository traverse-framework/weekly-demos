// Headless Chrome screenshots of the LIVE page (BASE, default http://127.0.0.1:8782/) over the DevTools
// protocol (no desktop browser, no extra npm deps). Usage: BASE=... node hosts/screenshots.mjs
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const chrome = process.env.CHROME || execSync("command -v google-chrome || command -v chromium || command -v chromium-browser", { shell: "/bin/bash" }).toString().trim();
const prof = mkdtempSync(join(tmpdir(), "refusals-shot-"));
const port = 9333 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "about:blank"], { stdio: "ignore" });
let targets; for (let i = 0; i < 50 && !targets; i++) { await new Promise((r) => setTimeout(r, 200)); try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch {} }
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const waiters = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else waiters.forEach((w) => w(d)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
const loaded = new Promise((r) => waiters.push((d) => d.method === "Page.loadEventFired" && r()));
const base = process.env.BASE || "http://127.0.0.1:8782"; await send("Page.navigate", { url: `${base}/` }); await loaded;
for (let i = 0; i < 40; i++) { const v = (await send("Runtime.evaluate", { expression: "!!document.querySelector(\"#matrix\")", returnByValue: true })).result.result.value; if (v) break; await new Promise((r) => setTimeout(r, 250)); }
await new Promise((r) => setTimeout(r, 500));
const rect = async (sel) => (await send("Runtime.evaluate", { expression: `(() => { const s = ${JSON.stringify(sel)}.split(",").map(q => document.querySelector(q)); const r = s.map(e => e.getBoundingClientRect()); const top = Math.min(...r.map(x => x.top)) + scrollY, bottom = Math.max(...r.map(x => x.bottom)) + scrollY; return JSON.stringify({ top, bottom }); })()`, returnByValue: true })).result.result.value;
async function shot(name, sel, pad = 16) {
  const { top, bottom } = JSON.parse(await rect(sel));
  const y = Math.max(0, top - pad);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y, width: 1500, height: bottom - y + pad, scale: 1 } });
  writeFileSync(`docs/screenshots/${name}.png`, Buffer.from(r.result.data, "base64")); console.log("wrote", `docs/screenshots/${name}.png`, Math.round(bottom - y + pad), "px tall");
}
await shot("01-hero", ".actions,#hero");
await shot("02-refusal-matrix", "#matrix");
await shot("03-trace-and-honesty", "#trace,#honesty");
ws.close(); proc.kill(); await new Promise((r) => setTimeout(r, 500)); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch {} process.exit(0);
