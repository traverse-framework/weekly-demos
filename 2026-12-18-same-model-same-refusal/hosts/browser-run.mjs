// Browser leg: headless Chrome opens the live page at /#auto over CDP.
// Runs all 14 cases in real browser WASM (traverse-embedder-web@0.17.1 + FetchBundleLoader)
// and POSTs proof/browser.json back to the server.
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.env.BASE || "http://127.0.0.1:8783";
const chrome = process.env.CHROME || execSync("command -v google-chrome || command -v chromium || command -v chromium-browser", { shell: "/bin/bash" }).toString().trim();
const prof = mkdtempSync(join(tmpdir(), "same-model-browser-"));
const port = 9900 + Math.floor(Math.random() * 500);
const before = existsSync("proof/browser.json") ? statSync("proof/browser.json").mtimeMs : 0;

const proc = spawn(chrome, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
  `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "about:blank",
], { stdio: "ignore" });

let targets;
for (let i = 0; i < 50 && !targets; i++) {
  await new Promise((r) => setTimeout(r, 200));
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch {}
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Page.enable");
await send("Page.navigate", { url: `${base}/#auto` });

let status = "";
for (let i = 0; i < 160; i++) {
  await new Promise((r) => setTimeout(r, 500));
  const v = (await send("Runtime.evaluate", {
    expression: "document.title + ' | ' + (document.getElementById('status')?.textContent ?? '')",
    returnByValue: true,
  })).result?.result?.value ?? "";
  status = v;
  if (v.startsWith("done") || v.startsWith("error")) break;
}

ws.close();
proc.kill();
await new Promise((r) => setTimeout(r, 500));
try { rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch {}

const fresh = existsSync("proof/browser.json") && statSync("proof/browser.json").mtimeMs > before;
console.log(status, fresh ? "(proof/browser.json written)" : "(NO new browser proof)");
process.exit(fresh ? 0 : 1);
