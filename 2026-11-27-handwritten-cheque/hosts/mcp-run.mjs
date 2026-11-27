// Native leg: the published traverse-mcp v0.17.1 binary (wasmtime) in Mode A "verified_public",
// newline-delimited JSON over stdio. It runs the three pure steps of the chain with the SAME request
// builders and the SAME catalog WASM digests as Node and Deno. The model scores it feeds in come
// from the SIGNED conformance vector output frames (the reference the Node/Deno model frames must
// equal), decoded with the same decodeLogits.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CHEQUES, CAPS, decodeLogits, resolveInput, authorizeInput, formatInput, FREESTYLE_PURE, FREESTYLE_TENANT, stable } from "./cheque-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HOME = process.env.MCP_HOME || path.join(process.env.TMPDIR || "/tmp", "traverse-mcp-0.17.1");
const BIN = process.env.TRAVERSE_MCP_BIN || path.join(HOME, "traverse-mcp");
const CACHE = process.env.MCP_CACHE || path.join(HOME, "cache");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const vector = JSON.parse(fs.readFileSync(path.join(root, "published/package/vector.json"), "utf8"));
const catalog = JSON.parse(fs.readFileSync(path.join(root, "published/catalog.json"), "utf8"));
const versionOf = (id) => catalog.capabilities.find((e) => e.contract.id === id)?.contract.version ?? "1.0.0";

let n = 0;
const request = (id, input) => { const version = versionOf(id); return { command: "execute_entrypoint", entrypoint_kind: "capability", id, version, request: {
  kind: "runtime_request", schema_version: "1.0.0", request_id: `cheque-${++n}`, intent: { capability_id: id, capability_version: version }, input,
  lookup: { scope: "public_only", allow_ambiguity: false }, context: { requested_target: "local", caller: "cheque-agent" }, governing_spec: "006-runtime-request-execution" } }; };

async function session(commands) {
  const child = spawn(BIN, ["stdio", "--cache", CACHE], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
  for (const c of commands) child.stdin.write(JSON.stringify(c) + "\n");
  child.stdin.end();
  const code = await new Promise((r) => child.on("close", r));
  const parse = (t) => t.trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return l; } });
  return { code, lines: parse(out), errs: parse(err) };
}
const outputOf = (e) => e?.result?.output ?? null;
async function one(id, input) {
  const t0 = Date.now(); const s = await session([request(id, input)]); const ms = Date.now() - t0;
  const env = s.lines.find((l) => l?.kind !== "mcp_stdio_server_startup") ?? null;
  const output = outputOf(env);
  const error = output ? null : (s.errs.find((e) => typeof e === "object") ?? env?.error ?? env ?? { code: `exit_${s.code}` });
  return { capability: CAPS[id] ?? id, output, error, ms, exit_code: s.code, input_sha256: sha(stable(input)), output_sha256: output ? sha(stable(output)) : null };
}

const startup = (await session([{ command: "describe_server" }])).lines;
const cheques = [];
for (const chq of CHEQUES) {
  const steps = []; const digits = [];
  for (const [i, ch] of [...chq.written].entries()) {
    const read_ = decodeLogits(vector.cases[Number(ch)].output_frame_hex);
    const r = await one("classification.outcome-resolve", resolveInput(chq.id, i, read_));
    steps.push({ step: `confidence check digit ${i + 1}`, ...r });
    digits.push({ written: Number(ch), read: read_.label, score_millis: read_.score_millis, state: r.output?.state, reason: r.output?.reason });
  }
  const amount_read = Number(digits.map((d) => d.read).join(""));
  const read_state = digits.every((d) => d.state === "provisional") ? "provisional" : "unknown";
  const auth = await one("core.authorize", authorizeInput(chq, amount_read, read_state)); steps.push({ step: "authorize deposit", ...auth });
  const fmt = await one("formatting.format-currency", formatInput(amount_read)); steps.push({ step: "format amount", ...fmt });
  cheques.push({ ...chq, digits, amount_read, read_state, decision: auth.output?.decision, rule: auth.output?.matched_rules?.[0]?.rule_id ?? auth.output?.reason_code, obligations: auth.output?.obligations ?? [], formatted: fmt.output?.formatted, steps });
}
const freestyle = [];
for (const [label, id, input] of [...FREESTYLE_PURE, FREESTYLE_TENANT]) {
  const r = await one(id, input);
  freestyle.push({ label, ...r, failed_closed: r.output?.decision !== "allow", code: r.error?.code ?? r.error?.error?.code ?? r.output?.reason_code ?? r.output?.status ?? null });
}
// Honest probe: can this native agent host run the governed model step too?
const modelProbe = await one("model.execute", JSON.parse(fs.readFileSync(path.join(root, "published/input.json"), "utf8")));
const cached = fs.readdirSync(path.join(CACHE, "sha256")).map((f) => ({ file: f, sha256: sha(fs.readFileSync(path.join(CACHE, "sha256", f))) }));
const proof = { host: "traverse-mcp (native wasmtime, Mode A stdio)", binary: { version: startup[0]?.server_version ?? null, sha256: sha(fs.readFileSync(BIN)), source: "release traverse-mcp-v0.17.1 x86_64-unknown-linux-gnu (checksum verified)" },
  startup: startup[0] ?? null, cache_digests: cached, cheques, freestyle, model_execute_probe: { output: modelProbe.output, error: modelProbe.error, exit_code: modelProbe.exit_code } };
fs.writeFileSync(path.join(root, "proof/agent-mcp.json"), JSON.stringify(proof, null, 2));
for (const c of cheques) console.log(c.id, c.digits.map((d) => `${d.read}@${d.score_millis}:${d.state}`).join(" "), c.amount_read, c.decision, c.rule, c.formatted);
for (const f of freestyle) console.log("freestyle", f.failed_closed ? "FAILED CLOSED" : "!!OPEN", f.code, "|", f.label);
console.log("model.execute probe:", JSON.stringify(modelProbe.output ?? modelProbe.error).slice(0, 300));
