import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { build, loadData, viewData } from "./tools/build-report.mjs";
import { CSS } from "./public/render.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const PORT = Number(process.env.PORT || 8785);
const HOST = "127.0.0.1";
const DEMO = "live-model-hot-swap-2027-01-01";
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml",
};
const ALLOWED = ["public/", "bundle/", "published/", "conformance/", "hosts/", "proof/", "docs/", "node_modules/traverse-embedder-web/"];

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname); }
  catch { res.writeHead(400); res.end(); return; }

  if (req.method === "GET" && pathname === "/api/status") {
    return sendJson(res, 200, { ok: true, demo: DEMO, root, pid: process.pid, port: PORT, hosts: Object.keys(loadData().hosts) });
  }
  if (req.method === "GET" && pathname === "/api/view") {
    try {
      const data = loadData();
      const cp = path.join(root, "proof/compare.json");
      data.compare = fs.existsSync(cp) ? JSON.parse(fs.readFileSync(cp, "utf8")) : null;
      return sendJson(res, 200, viewData(data));
    } catch (e) { return sendJson(res, 500, { error: String(e.message ?? e) }); }
  }
  if (req.method === "GET" && pathname === "/styles.css") {
    res.writeHead(200, { "Content-Type": MIME[".css"], "Cache-Control": "no-store" });
    return res.end(CSS);
  }
  if (req.method === "POST" && pathname === "/api/browser-proof") {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > 2_000_000) req.destroy(); else chunks.push(c);
    });
    req.on("end", () => {
      try {
        const proof = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (proof?.host_id !== "chromium" || !Array.isArray(proof.scenarios)) return sendJson(res, 400, { ok: false, error: "invalid chromium proof" });
        fs.writeFileSync(path.join(root, "proof/chromium.json"), JSON.stringify(proof, null, 2) + "\n");
        const c = build();
        sendJson(res, 200, { ok: true, passed: c.hosts.chromium.passed, total: c.hosts.chromium.total });
      } catch (e) { sendJson(res, 500, { ok: false, error: String(e.message ?? e) }); }
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return; }
  const rel = pathname === "/" ? "public/index.html" : pathname.replace(/^\/+/, "");
  const full = path.resolve(root, rel);
  const normalized = path.relative(root, full).split(path.sep).join("/");
  if (!ALLOWED.some(p => normalized.startsWith(p)) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    res.writeHead(404); res.end("Not found"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(full)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(full).pipe(res);
});
server.listen(PORT, HOST, () => console.log("Live model hot-swap listening on http://" + HOST + ":" + PORT));
