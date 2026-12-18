import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const PORT = Number(process.env.PORT || 8783);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".sha256": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const ALLOWED_PREFIXES = [
  "/public/",
  "/bundle/",
  "/bundle-tampered/",
  "/published/",
  "/conformance/",
  "/hosts/",
  "/proof/",
  "/docs/",
  "/node_modules/traverse-embedder-web/dist/",
];

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = decodeURIComponent(url.pathname);

  if (req.method === "GET" && p === "/api/status") {
    const proofs = fs.existsSync(path.join(root, "proof"))
      ? fs.readdirSync(path.join(root, "proof")).filter((f) => f.endsWith(".json")).sort()
      : [];
    return sendJson(res, 200, {
      ok: true,
      demo: "2026-12-18-same-model-same-refusal",
      traverse_version: "0.17.1",
      port: PORT,
      proofs,
    });
  }

  if (req.method === "GET" && p === "/api/compare") {
    const fp = path.join(root, "proof/compare.json");
    if (!fs.existsSync(fp)) return sendJson(res, 404, { error: "compare.json not built yet" });
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    return fs.createReadStream(fp).pipe(res);
  }

  if (req.method === "POST" && p === "/api/browser-proof") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const parsed = JSON.parse(body);
      fs.mkdirSync(path.join(root, "proof"), { recursive: true });
      fs.writeFileSync(path.join(root, "proof/browser.json"), JSON.stringify(parsed, null, 2) + "\n");
      return sendJson(res, 200, { ok: true, results: parsed.results?.length ?? 0 });
    } catch (err) {
      return sendJson(res, 400, { error: String(err) });
    }
  }

  let fileRel;
  if (p === "/" || p === "/index.html") {
    fileRel = "public/index.html";
  } else if (ALLOWED_PREFIXES.some((pre) => p.startsWith(pre))) {
    fileRel = p.slice(1);
  } else {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found");
  }

  const full = path.resolve(root, fileRel);
  if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found");
  }

  const ext = path.extname(full);
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(full).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`same-model-same-refusal listening on http://127.0.0.1:${PORT}`);
});
