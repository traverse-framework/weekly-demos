// Shared runner for Node, Deno, and Chromium.
// Imports ONLY published traverse-embedder-web@0.17.1, zero hand-written shims.
import {
  BundleEmbedder,
  ExactModelBrowserHost,
  MODEL_RUNTIME_CONNECTOR,
  MODEL_RUNTIME_CONNECTOR_VERSION,
  exactModelMediatedConnector,
} from "traverse-embedder-web";

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text) => Uint8Array.from(text.match(/../g), (pair) => parseInt(pair, 16));
const trim = (s, n = 260) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

function flipHexByte(hexStr) {
  const bytes = unhex(hexStr);
  bytes[0] ^= 0x01;
  return hex(bytes);
}

function errorPrefix(msg) {
  if (typeof msg !== "string") return null;
  const m = msg.match(/^([a-z0-9_]+):/i);
  return m ? m[1] : null;
}

export async function runModelConformance({
  read,
  loader,
  manifestPath = "bundle/app.manifest.json",
  tamperedManifestPath = "bundle-tampered/app.manifest.json",
  platform = "local",
  hostLabel,
}) {
  const readJson = async (p) => JSON.parse(new TextDecoder().decode(await read(p)));
  const pack = await readJson("conformance/model-refusals.json");
  const vector = await readJson("published/package/vector.json");
  const baseInput = await readJson("published/input.json");
  const manifestBytes = new Uint8Array(await read("published/package/model.manifest.json"));
  const wasmBytes = new Uint8Array(await read("published/package/model.wasm"));
  const sigBytes = new Uint8Array(await read("published/package/model.sig.json"));
  const sigJson = JSON.parse(new TextDecoder().decode(sigBytes));

  const results = [];
  for (const c of pack.cases) {
    const t0 = performance.now();
    try {
      let pin = { ...vector.pin };
      if (c.op === "pin_mismatch") {
        pin = { ...pin, digest: c.pin_digest };
      } else if (c.op === "rights_mismatch") {
        pin = { ...pin, rights: { ...pin.rights, license_id: "MIT" } };
      }

      const host = new ExactModelBrowserHost([pin], {
        trustedPublicKeysHex: c.op === "untrusted" ? [] : [vector.trusted_public_key_hex],
        ...(c.op === "no_usage" ? {} : { modelUsage: "non_commercial" }),
      });

      const pkgWasm = c.op === "tamper_model_wasm"
        ? (() => { const b = new Uint8Array(wasmBytes); b[b.length - 1] ^= 1; return b; })()
        : wasmBytes;
      const pkgSig = c.op === "tamper_sig"
        ? new TextEncoder().encode(JSON.stringify({ ...sigJson, signature: flipHexByte(sigJson.signature) }))
        : sigBytes;

      let registrationReason = null;
      try {
        await host.registerPackage(manifestBytes, pkgWasm, pkgSig, { policy_ref: "policy:default-wasm-cpu" });
      } catch (err) {
        registrationReason = err?.reason ?? null;
      }

      if (c.op === "revoke") {
        host.setPackageStatus({ [vector.pin.digest]: { status: "revoked", reason: "demo-kill-switch" } });
      }

      const mPath = c.op === "tampered_bundle" ? tamperedManifestPath : manifestPath;
      let embedder;
      try {
        embedder = await BundleEmbedder.init({ manifestPath: mPath, loader, platform });
      } catch (err) {
        const msg = trim(err?.message ?? String(err));
        const code = err?.code ?? errorPrefix(msg) ?? "init_error";
        results.push({
          id: c.id,
          group: c.group,
          expect: c.expect,
          expected_reason: c.expected_reason,
          stage: "init",
          registration_reason: registrationReason,
          submit_status: "init_error",
          code,
          reason: err?.reason ?? (msg?.includes("digest mismatch") ? "digest_mismatch" : code),
          message: msg,
          output_match: false,
          output_frame_hex: null,
          model_evidence: null,
          ms: Math.round(performance.now() - t0),
        });
        continue;
      }

      const events = [];
      embedder.subscribe((e) => events.push(e));

      if (c.op !== "unbound") {
        embedder.activateMediatedConnector(
          MODEL_RUNTIME_CONNECTOR,
          MODEL_RUNTIME_CONNECTOR_VERSION,
          exactModelMediatedConnector(host, { allowedClassifications: ["public"] }),
        );
      }

      const frameHex = c.op === "bad_frame"
        ? c.bad_frame_hex
        : vector.cases[c.case_index ?? 0].input_frame_hex;
      const inputRef = host.io.stageModelInput(unhex(frameHex), 4096);

      const req = { ...baseInput, input_ref: inputRef };
      if (c.op === "missing_model_ref") {
        delete req.model_ref;
      }

      if (c.op === "after_shutdown") {
        embedder.shutdown();
      }

      const outcome = await embedder.submitAsync("model.execute", req);
      const terminal = events.find((e) => e.event_type === "capability_result" || e.event_type === "error");
      const out = terminal?.data?.output ?? null;

      if (outcome.status === "accepted" && out && out.status === "ok") {
        const expectedHex = vector.cases[c.case_index ?? 0].output_frame_hex;
        const actualHex = out.output_ref ? hex(host.io.readModelOutput(out.output_ref, 56)) : null;
        results.push({
          id: c.id,
          group: c.group,
          expect: c.expect,
          expected_reason: c.expected_reason,
          stage: "completed",
          registration_reason: registrationReason,
          submit_status: outcome.status,
          code: "ok",
          reason: null,
          message: null,
          output_match: actualHex === expectedHex,
          output_frame_hex: actualHex,
          model_evidence: out.model_evidence ?? null,
          ms: Math.round(performance.now() - t0),
        });
      } else {
        const termErr = terminal?.data?.error ?? terminal?.data ?? null;
        const errObj = out?.error ?? outcome.error ?? termErr ?? {};
        const effectiveCode = errObj.code ?? out?.reason ?? outcome.status ?? "error";
        const effectiveReason = out?.reason ?? errObj.reason ?? registrationReason ?? errObj.code ?? null;
        const effectiveMsg = trim(errObj.message ?? out?.message ?? JSON.stringify(terminal ?? outcome));
        results.push({
          id: c.id,
          group: c.group,
          expect: c.expect,
          expected_reason: c.expected_reason,
          stage: outcome.status === "accepted" ? (terminal?.event_type === "error" ? "runtime_error" : "capability_error") : "submit_rejected",
          registration_reason: registrationReason,
          submit_status: outcome.status,
          code: effectiveCode,
          reason: effectiveReason,
          message: effectiveMsg,
          output_match: false,
          output_frame_hex: null,
          model_evidence: null,
          ms: Math.round(performance.now() - t0),
        });
      }
      try { embedder.shutdown(); } catch {}
    } catch (err) {
      results.push({
        id: c.id,
        group: c.group,
        expect: c.expect,
        expected_reason: c.expected_reason,
        stage: "exception",
        registration_reason: null,
        submit_status: "exception",
        code: err?.code ?? "exception",
        reason: err?.reason ?? null,
        message: trim(err?.message ?? String(err)),
        output_match: false,
        output_frame_hex: null,
        model_evidence: null,
        ms: Math.round(performance.now() - t0),
      });
    }
  }

  return {
    host: hostLabel,
    sdk: "traverse-embedder-web@0.17.1",
    platform,
    ran_at: new Date().toISOString(),
    results,
  };
}
