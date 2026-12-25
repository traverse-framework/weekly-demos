import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const PORT = Number(process.env.PORT || 8784);
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".sha256": "text/plain; charset=utf-8",
};

const ALLOWED_PREFIXES = [
  "public/",
  "bundle/",
  "published/",
  "conformance/",
  "hosts/",
  "proof/",
  "docs/",
  "node_modules/traverse-embedder-web/",
];

function listProofs() {
  const proofDir = path.join(root, "proof");
  const hosts = {};
  for (const h of ["node", "deno", "chromium", "native", "dotnet", "mcp"]) {
    const p = path.join(proofDir, `${h}.json`);
    if (fs.existsSync(p)) {
      hosts[h] = JSON.parse(fs.readFileSync(p, "utf8"));
    }
  }
  const cmpPath = path.join(proofDir, "compare.json");
  const compare = fs.existsSync(cmpPath) ? JSON.parse(fs.readFileSync(cmpPath, "utf8")) : null;
  return { hosts, compare };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === "GET" && pathname === "/api/status") {
    const { hosts } = listProofs();
    return sendJson(res, 200, { ok: true, port: PORT, hosts: Object.keys(hosts) });
  }

  if (req.method === "GET" && pathname === "/api/proofs") {
    return sendJson(res, 200, listProofs());
  }

  if (req.method === "POST" && pathname === "/api/browser-proof") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        const proof = JSON.parse(raw);
        if (!proof || proof.host_id !== "chromium" || !Array.isArray(proof.scenarios)) {
          return sendJson(res, 400, { ok: false, error: "invalid chromium proof payload" });
        }
        const outPath = path.join(root, "proof/chromium.json");
        fs.writeFileSync(outPath, JSON.stringify(proof, null, 2) + "\n");
        execFileSync(process.execPath, [path.join(root, "tools/build-report.mjs")], {
          cwd: root,
          stdio: "pipe",
        });
        const { hosts, compare } = listProofs();
        return sendJson(res, 200, {
          ok: true,
          saved: "proof/chromium.json",
          hosts: Object.keys(hosts),
          all_full_model_hosts_conformant: compare?.all_full_model_hosts_conformant ?? false,
        });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: String(err?.message ?? err) });
      }
    });
    return;
  }

  let rel = pathname === "/" ? "public/index.html" : pathname.replace(/^\/+/, "");
  if (!ALLOWED_PREFIXES.some((p) => rel.startsWith(p))) {
    // Allow root-level public files like /app.js or /styles.css
    const pubCandidate = path.join("public", rel);
    if (fs.existsSync(path.join(root, pubCandidate))) {
      rel = pubCandidate;
    } else {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
  }

  const fullPath = path.resolve(root, rel);
  if (!fullPath.startsWith(root) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`One Workflow Every Host server listening on http://${HOST}:${PORT}`);
});
