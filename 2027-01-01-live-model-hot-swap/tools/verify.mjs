// Verifies shipped capability, runtime and MCP cache contents against the allowlist and release digests.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
const json = p => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const allow = fs.readFileSync(path.join(root, "catalog.allowlist"), "utf8").split("\n").map(l => l.replace(/#.*/, "").trim()).filter(Boolean);
if (!allow.length) throw new Error("catalog.allowlist is empty");
const catalog = json("published/catalog.json");
const refs = (catalog.capabilities ?? []).map(c => c.reference);
if (!catalog._minimal || !same(allow, refs)) throw new Error("published/catalog.json must be a minimal catalog matching catalog.allowlist");

if (process.argv[2] === "--check-allowlist") process.exit(0);

if (process.argv[2] === "--mcp") {
  const home = process.argv[3];
  const dir = path.join(home, "cache", "refs");
  const actual = fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).artifact_digest);
  const expected = catalog.capabilities.map(e => e.contract.artifact.digest);
  if (actual.length !== expected.length || !same(actual, expected)) throw new Error("MCP cache refs do not match catalog.allowlist");
  console.error("MCP cache: " + actual.length + " cached capabilities, all allowlisted");
  process.exit(0);
}

for (const e of catalog.capabilities) {
  const dir = path.join(root, "bundle/components", e.contract.id);
  const m = JSON.parse(fs.readFileSync(path.join(dir, "component.manifest.json"), "utf8"));
  if ("sha256:" + sha(fs.readFileSync(path.join(dir, m.wasm_binary_path))) !== e.contract.artifact.digest)
    throw new Error(e.reference + ": capability digest mismatch");
}
if (!same(fs.readdirSync(path.join(root, "bundle/components")), catalog.capabilities.map(e => e.contract.id)))
  throw new Error("bundle contains components outside catalog.allowlist");
if (sha(fs.readFileSync(path.join(root, "bundle/runtime/runtime.wasm"))) !== json("published/runtime-release.json").sha256)
  throw new Error("runtime.wasm digest mismatch");
if (json("node_modules/traverse-embedder-web/package.json").version !== "0.17.1")
  throw new Error("expected traverse-embedder-web 0.17.1");
console.log("verified: " + allow.length + " allowlisted capabilities, runtime.wasm, SDK 0.17.1");
