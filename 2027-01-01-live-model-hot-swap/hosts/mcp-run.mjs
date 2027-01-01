// Agent host: published traverse-mcp v0.17.1 Mode A over real JSON-RPC stdio.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { stable } from "./hotswap-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MCP_HOME = process.env.MCP_HOME || "/tmp/hot-swap-mcp-0.17.1";
const BIN = path.join(MCP_HOME, "traverse-mcp");
const CACHE = path.join(MCP_HOME, "cache");

const spec = JSON.parse(fs.readFileSync(path.join(root, "conformance/scenarios.json"), "utf8"));
const models = JSON.parse(fs.readFileSync(path.join(root, "published/models.json"), "utf8"));
const nodeProof = JSON.parse(fs.readFileSync(path.join(root, "proof/node.json"), "utf8"));
const baseInput = JSON.parse(fs.readFileSync(path.join(root, "published/input.json"), "utf8"));

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const trim = (s, n = 260) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

let reqSeq = 0;
function makeRequest(capRef, input) {
  const [, rest] = capRef.split("/");
  const [id, version] = rest.split("@");
  return {
    command: "execute_entrypoint",
    entrypoint_kind: "capability",
    id,
    version,
    request: {
      kind: "runtime_request",
      schema_version: "1.0.0",
      request_id: `hot-swap-${++reqSeq}`,
      intent: { capability_id: id, capability_version: version },
      input,
      lookup: { scope: "public_only", allow_ambiguity: false },
      context: { requested_target: "local", caller: "hot-swap-mcp" },
      governing_spec: "006-runtime-request-execution",
    },
  };
}

async function stdioCall(commands) {
  const child = spawn(BIN, ["stdio", "--cache", CACHE], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  for (const c of commands) child.stdin.write(JSON.stringify(c) + "\n");
  child.stdin.end();
  const code = await new Promise((r) => child.on("close", r));
  const parse = (t) =>
    t.trim().split("\n").filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return l; }
    });
  return { code, lines: parse(out), errs: parse(err) };
}

async function invokeMcp(capRef, input) {
  const t0 = Date.now();
  const s = await stdioCall([makeRequest(capRef, input)]);
  const ms = Date.now() - t0;
  const env = s.lines.find((l) => l?.kind !== "mcp_stdio_server_startup") ?? null;
  const output = env?.result?.output ?? null;
  const errObj = s.errs.find((e) => typeof e === "object") ?? env?.result?.error ?? env?.error ?? null;
  return { output, errObj, exitCode: s.code, ms };
}


// Every scenario sends its own exact model reference to traverse-mcp.
const results = [];
let current = "v1";
for (const sc of spec.scenarios) {
  if (sc.action === "cutover") current = spec.deprecation.replacement_package;
  const selected = sc.route === "current" ? current : sc.route;
  const pin = models.packages[selected].pin;
  const input = { ...baseInput, model_ref: { model_id: pin.model_id, version: pin.version, digest: "sha256:" + pin.digest } };
  const p = await invokeMcp(spec.capabilities.step1, input);
  const succeeded = p.output?.status === "ok";
  const code = p.output?.error?.code ?? p.errObj?.code ?? (succeeded ? null : "connector_unavailable");
  const message = trim(p.output?.error?.message ?? p.errObj?.message ?? JSON.stringify(p.output ?? p.errObj));
  // Derive a stable reason from the actual MCP error text.
  const missing = JSON.stringify([p.output, p.errObj]).includes("missing_required_connector");
  const reason = succeeded ? null : missing ? "missing_required_connector" : (p.output?.reason ?? p.output?.error?.reason ?? code);

  // Independent downstream check only: feed the Node result into the stateless capability.
  // This is not an end-to-end MCP inference and is labelled as such.
  const node = nodeProof.scenarios.find((s) => s.id === sc.id);
  let downstream = null;
  if (node?.status === "ok") {
    const label = String(node.digit);
    const s2 = await invokeMcp(spec.capabilities.step2, {
      evidence: { id: "digit-request", compatible: true, score_millis: node.score_millis, label },
      candidate: { label, status: "expected" },
      policy: spec.read_policy,
    });
    downstream = {
      status: s2.output ? "ok" : "error",
      state: s2.output?.state ?? null,
      output_sha256: s2.output ? sha(stable(s2.output)) : null,
      replayed_from: "node",
    };
  }
  const rec = {
    id: sc.id, title: sc.title, action: sc.action, registration: null,
    selected, active_route: null,
    status: succeeded ? "ok" : "error",
    model_version: null, model_digest: null, package_status: null, status_reason: null, license_id: null,
    tensor_bytes: 0, tensor_sha256: null, tensor_hex: null, digit: null, score_millis: null,
    error_code: code, error_reason: reason, error_message: message,
    downstream_invocations: downstream ? 1 : 0, downstream,
    ms: p.ms,
  };
  console.log(sc.id.padEnd(20), selected, rec.status, reason ?? "-", "downstream=" + (downstream?.state ?? "-"));
  results.push(rec);
}
fs.writeFileSync(path.join(root, "proof/mcp.json"), JSON.stringify({
  host_id: "mcp", host: "traverse-mcp 0.17.1", sdk: "traverse-mcp@0.17.1", platform: "mcp-stdio",
  execution_path: "JSON-RPC stdio Mode A; model.execute blocked; downstream capability tested independently with Node outputs",
  binary_sha256: sha(fs.readFileSync(BIN)),
  generated_at: new Date().toISOString(), scenarios: results,
}, null, 2) + "\n");
