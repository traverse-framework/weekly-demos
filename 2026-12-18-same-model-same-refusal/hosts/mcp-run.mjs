// Agent host: published traverse-mcp v0.17.1 binary (native Wasmtime) in Mode A "verified_public".
// Tests what Mode A actually does when an agent invokes model/model.execute@1.0.0:
// Mode A does not activate traverse.model-runtime (no Spec 138 mediated model host), so valid
// model.execute calls fail closed with connector_unavailable, invalid_input fails closed inside
// the guest/validator, tampered cache fails closed on digest verification, and shutdown stops
// accepting requests. Every single result is recorded verbatim.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HOME = process.env.MCP_HOME || path.join(process.env.TMPDIR || "/tmp", "same-model-mcp-0.17.1");
const BIN = process.env.TRAVERSE_MCP_BIN || path.join(HOME, "traverse-mcp");
const CACHE = path.join(HOME, "cache");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const trim = (s, n = 260) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

const pack = JSON.parse(fs.readFileSync(path.join(root, "conformance/model-refusals.json"), "utf8"));
const baseInput = JSON.parse(fs.readFileSync(path.join(root, "published/input.json"), "utf8"));

function execLine(inputObj, n) {
  return JSON.stringify({
    command: "execute_entrypoint",
    entrypoint_kind: "capability",
    id: "model.execute",
    version: "1.0.0",
    request: {
      kind: "runtime_request",
      schema_version: "1.0.0",
      request_id: `model-refusal-${n}`,
      intent: { capability_id: "model.execute", capability_version: "1.0.0" },
      input: inputObj,
      lookup: { scope: "public_only", allow_ambiguity: false },
      context: { requested_target: "local", caller: "model-refusal-agent" },
      governing_spec: "006-runtime-request-execution",
    },
  });
}

async function session(lines, cache = CACHE) {
  const child = spawn(BIN, ["stdio", "--cache", cache], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  for (const l of lines) child.stdin.write(l + "\n");
  child.stdin.end();
  const code = await new Promise((r) => child.on("close", r));
  const parse = (t) => t.trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return l; } });
  return { code, lines: parse(out), errs: parse(err) };
}

// Tampered cache: 1-bit flip in cached model-execute-agent.wasm
const tampered = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "same-model-mcp-tampered-"));
fs.cpSync(CACHE, tampered, { recursive: true });
const capHex = pack.capability.wasm_digest.replace("sha256:", "");
{
  const f = path.join(tampered, "sha256", capHex);
  const b = fs.readFileSync(f);
  b[b.length - 100] ^= 0x01;
  fs.writeFileSync(f, b);
}

const startup = (await session([JSON.stringify({ command: "describe_server" })])).lines[0];
const results = [];
let n = 0;

for (const c of pack.cases) {
  const t0 = Date.now();
  const req = { ...baseInput };
  if (c.op === "missing_model_ref") delete req.model_ref;

  let s;
  if (c.op === "after_shutdown") {
    s = await session([JSON.stringify({ command: "shutdown" }), execLine(req, ++n)]);
  } else if (c.op === "tampered_bundle") {
    s = await session([execLine(req, ++n)], tampered);
  } else {
    s = await session([execLine(req, ++n)]);
  }

  const env = s.lines.find((l) => l && typeof l === "object" && l.kind === "mcp_stdio_server_entrypoint_execution");
  const errObj = s.errs.find((e) => typeof e === "object") ?? s.lines.find((l) => l?.kind === "mcp_stdio_server_error");
  const out = env?.result?.output ?? null;

  let rec;
  if (c.op === "after_shutdown" && !env && !errObj) {
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: "submit_rejected", registration_reason: null, submit_status: "no_reply",
      code: "no_reply_after_shutdown", reason: "no_reply_after_shutdown",
      message: "shutdown ended the stdio session; subsequent execute_entrypoint received no reply",
      output_match: false, output_frame_hex: null, model_evidence: null, ms: Date.now() - t0,
    };
  } else if (out && out.status === "ok") {
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: "completed", registration_reason: null, submit_status: "accepted",
      code: "ok", reason: null, message: null,
      output_match: false, output_frame_hex: null, model_evidence: out.model_evidence ?? null, ms: Date.now() - t0,
    };
  } else if (out && out.status === "error") {
    const r = out.reason ?? out.error?.reason ?? out.error?.code ?? "error";
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: "capability_error", registration_reason: null, submit_status: "accepted",
      code: out.error?.code ?? r, reason: r,
      message: trim(out.error?.message ?? JSON.stringify(out)),
      output_match: false, output_frame_hex: null, model_evidence: null, ms: Date.now() - t0,
    };
  } else if (env?.result?.error) {
    const e = env.result.error;
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: "runtime_error", registration_reason: null, submit_status: "error",
      code: e.code ?? "error", reason: e.code ?? "error", message: trim(e.message),
      output_match: false, output_frame_hex: null, model_evidence: null, ms: Date.now() - t0,
    };
  } else if (errObj) {
    const msg = trim(errObj.message ?? JSON.stringify(errObj));
    const reason = msg?.toLowerCase().includes("digest") ? "digest_mismatch" : (errObj.code ?? "server_error");
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: c.op === "tampered_bundle" ? "init" : "submit_rejected",
      registration_reason: null, submit_status: "error",
      code: errObj.code ?? "server_error", reason, message: msg,
      output_match: false, output_frame_hex: null, model_evidence: null, ms: Date.now() - t0,
    };
  } else {
    rec = {
      id: c.id, group: c.group, expect: c.expect, expected_reason: c.expected_reason,
      stage: "no_result", registration_reason: null, submit_status: "no_result",
      code: "no_result", reason: "no_result", message: trim(JSON.stringify(s)),
      output_match: false, output_frame_hex: null, model_evidence: null, ms: Date.now() - t0,
    };
  }
  results.push(rec);
  console.log(`${rec.id.padEnd(32)} ${rec.stage.padEnd(16)} reason=${String(rec.reason ?? "-").padEnd(24)} code=${String(rec.code ?? "-").padEnd(22)} (${rec.ms}ms)`);
}

fs.rmSync(tampered, { recursive: true, force: true });

const proof = {
  host: "traverse-mcp 0.17.1 (agent host, native Wasmtime, Mode A stdio)",
  sdk: "traverse-mcp@0.17.1",
  platform: "local",
  binary_sha256: sha(fs.readFileSync(BIN)),
  startup: startup ? { mode: startup.mode, status: startup.status, supported_commands: startup.supported_commands } : null,
  architecture_note: "traverse-mcp 0.17.1 Mode A verifies catalog WASM digests and executes model/model.execute@1.0.0 in Wasmtime, but does not activate a traverse.model-runtime mediated connector (no Spec 138 model host in Mode A). Every model-governance call therefore fails closed with connector_unavailable rather than executing a model.",
  results,
};
fs.writeFileSync(path.join(root, "proof/agent-mcp.json"), JSON.stringify(proof, null, 2) + "\n");
