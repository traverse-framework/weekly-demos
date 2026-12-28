// Agent host: the published traverse-mcp v0.17.1 binary (native wasmtime) in Mode A "verified_public".
// Its stdio surface is Traverse's own newline-delimited command envelope (describe_server,
// execute_entrypoint, ...), NOT MCP JSON-RPC: an `initialize` / `tools/call` request is refused
// (recorded below as a probe). Each case runs in its own session because the server exits on a
// hard failure. The cache holds ONLY the allowlisted refs (hosts/mcp-setup.sh, temp dir outside the tree).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { inputText } from "./web-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HOME = process.env.MCP_HOME || path.join(process.env.TMPDIR || "/tmp", "same-mistake-mcp-0.17.1");
const BIN = process.env.TRAVERSE_MCP_BIN || path.join(HOME, "traverse-mcp");
const CACHE = path.join(HOME, "cache");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const pack = JSON.parse(fs.readFileSync(path.join(root, "conformance/refusals.json"), "utf8"));
const versionOf = Object.fromEntries(pack.capabilities.map((c) => [c.id, c.version]));
const trim = (s, n = 300) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

// The input goes in as RAW text, so malformed JSON and lone-surrogate escapes reach the server unchanged.
function execLine(target, text, n) {
  const [id, pinned] = target.split("@"); const version = pinned ?? versionOf[id] ?? "1.0.0";
  const env = { command: "execute_entrypoint", entrypoint_kind: "capability", id, version, request: {
    kind: "runtime_request", schema_version: "1.0.0", request_id: `refusal-${n}`, intent: { capability_id: id, capability_version: version },
    input: "__INPUT__", lookup: { scope: "public_only", allow_ambiguity: false }, context: { requested_target: "local", caller: "refusal-agent" },
    governing_spec: "006-runtime-request-execution" } };
  return JSON.stringify(env).replace('"__INPUT__"', () => text);
}
async function session(lines, cache = CACHE) {
  const child = spawn(BIN, ["stdio", "--cache", cache], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
  for (const l of lines) child.stdin.write(l + "\n");
  child.stdin.end();
  const code = await new Promise((r) => child.on("close", r));
  const parse = (t) => t.trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return l; } });
  return { code, lines: parse(out), errs: parse(err) };
}
function classify(s) {
  const env = s.lines.find((l) => l && typeof l === "object" && l.kind === "mcp_stdio_server_entrypoint_execution");
  const err = s.errs.find((e) => typeof e === "object") ?? s.lines.find((l) => l?.kind === "mcp_stdio_server_error");
  const output = env?.result?.output ?? null;
  const warnings = (env?.result?.warnings ?? []).map((w) => w.code);
  if (output) return { stage: "completed", code: null, message: null, output, events: [env.kind, `result.status=${env.result.status}`], warnings, artifact_verification: env.artifact?.verification ?? null, exit_code: s.code };
  if (env?.result?.error) return { stage: "event", code: env.result.error.code ?? null, message: trim(env.result.error.message), output: null, events: [env.kind, `result.status=${env.result.status}`], warnings, exit_code: s.code };
  if (err) return { stage: "submit", code: err.code ?? null, message: trim(err.message), output: null, events: ["mcp_stdio_server_error"], exit_code: s.code };
  if (env?.error || env?.status === "error") return { stage: "submit", code: env.error?.code ?? env.code ?? null, message: trim(env.error?.message ?? JSON.stringify(env)), output: null, events: [env.kind ?? "envelope"], exit_code: s.code };
  return { stage: "no_result", code: null, message: trim(JSON.stringify(env ?? s.lines.at(-1))), output: null, events: [], exit_code: s.code };
}

// Tampered cache: a copy of the cache with 1 bit flipped in the cached format-currency WASM.
const tampered = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "same-mistake-mcp-tampered-"));
fs.cpSync(CACHE, tampered, { recursive: true });
const fcHex = pack.capabilities.find((c) => c.id === "formatting.format-currency").artifact_digest.replace("sha256:", "");
{ const f = path.join(tampered, "sha256", fcHex); const b = fs.readFileSync(f); b[b.length - 100] ^= 0x01; fs.writeFileSync(f, b); }

const startup = (await session([JSON.stringify({ command: "describe_server" })])).lines[0];
const rpc = await session([JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "refusal-agent", version: "0" } } }),
  JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "formatting.format-currency", arguments: { amount: 12.5, currency_code: "CAD" } } })]);
const results = []; let n = 0;
for (const c of pack.cases) {
  const op = c.op ?? "submit"; const text = inputText(c); const t0 = Date.now();
  let s;
  if (op === "after_shutdown") s = await session([JSON.stringify({ command: "shutdown" }), execLine(c.target, text, ++n)]);
  else if (op === "tampered") s = await session([execLine(c.target, text, ++n)], tampered);
  else s = await session([execLine(c.target, text, ++n)]);
  let r = classify(s);
  if (op === "after_shutdown" && r.stage === "no_result") r = { ...r, stage: "submit", code: "no_reply_after_shutdown", message: "the shutdown command ended the session; the next request got no reply (stdin not read)" };
  if (op === "strict_posture") r.note = "traverse-mcp 0.17.1 Mode A verifies artifact digests against the registry index; it has no signature-requiring posture for capability artifacts";
  const rec = { id: c.id, target: c.target, input_bytes: Buffer.byteLength(text), ...r, ms: Date.now() - t0 };
  results.push(rec);
  console.log(`${c.id} ${String(rec.stage).padEnd(10)} ${String(rec.code ?? "").padEnd(28)} ${rec.output ? JSON.stringify(rec.output).slice(0, 70) : (rec.message ?? "").slice(0, 70)}`);
}
fs.rmSync(tampered, { recursive: true, force: true });
const cached = fs.readdirSync(path.join(CACHE, "sha256")).map((f) => ({ file: f, sha256: sha(fs.readFileSync(path.join(CACHE, "sha256", f))) }));
const proof = {
  host: "traverse-mcp 0.17.1 (agent host, native wasmtime, Mode A stdio)",
  binary: { version: "traverse-mcp 0.17.1 (2fdce4a8)", sha256: sha(fs.readFileSync(BIN)), source: "release traverse-mcp-v0.17.1 x86_64-unknown-linux-gnu (checksum verified)" },
  startup: startup ? { mode: startup.mode, status: startup.status, discovery_source: startup.discovery_source, supported_commands: startup.supported_commands } : null,
  jsonrpc_probe: { sent: ["initialize", "tools/call"], exit_code: rpc.code, reply: rpc.errs.find((e) => typeof e === "object") ?? null },
  cache_digests: cached, results,
};
fs.writeFileSync(path.join(root, "proof/agent-mcp.json"), JSON.stringify(proof, null, 2) + "\n");
