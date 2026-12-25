// Shared 4-step workflow runner for Node, Deno, and Chromium.
// Imports ONLY published traverse-embedder-web@0.17.1 (zero fake shims).
import {
  BundleEmbedder,
  ExactModelBrowserHost,
  MODEL_RUNTIME_CONNECTOR,
  MODEL_RUNTIME_CONNECTOR_VERSION,
  exactModelMediatedConnector,
} from "traverse-embedder-web";

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (t) => Uint8Array.from(t.match(/../g), (p) => parseInt(p, 16));
const trim = (s, n = 260) => (typeof s === "string" && s.length > n ? s.slice(0, n) + "..." : s ?? null);

export const stable = (v) =>
  Array.isArray(v)
    ? `[${v.map(stable).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`
      : JSON.stringify(v);

export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return hex(new Uint8Array(d));
}

export function decodeLogits(frameHex) {
  const b = unhex(frameHex);
  const dv = new DataView(b.buffer);
  const logits = Array.from({ length: 10 }, (_, i) => dv.getFloat32(16 + 4 * i, true));
  const m = Math.max(...logits);
  const e = logits.map((x) => Math.exp(x - m));
  const s = e.reduce((a, c) => a + c, 0);
  const p = e.map((x) => x / s);
  const label = p.indexOf(Math.max(...p));
  return { label, score_millis: Math.floor(p[label] * 1000) };
}

export async function runWorkflowSuite({
  read,
  loader,
  manifestPath = "bundle/app.manifest.json",
  platform = "local",
  hostId,
  hostLabel,
  onScenario = () => {},
}) {
  const readJson = async (p) => JSON.parse(new TextDecoder().decode(await read(p)));
  const spec = await readJson("conformance/scenarios.json");
  const vector = await readJson("published/package/vector.json");
  const baseInput = await readJson("published/input.json");
  const manifestBytes = new Uint8Array(await read("published/package/model.manifest.json"));
  const wasmBytes = new Uint8Array(await read("published/package/model.wasm"));
  const sigBytes = new Uint8Array(await read("published/package/model.sig.json"));

  // One live host + one BundleEmbedder for the entire suite: demonstrates live status flips
  // (active -> deprecated -> revoked) on the SAME running host instance!
  const host = new ExactModelBrowserHost([vector.pin], {
    trustedPublicKeysHex: [vector.trusted_public_key_hex],
    modelUsage: "non_commercial",
  });
  await host.registerPackage(manifestBytes, wasmBytes, sigBytes, {
    policy_ref: "policy:default-wasm-cpu",
  });

  const embedder = await BundleEmbedder.init({ manifestPath, loader, platform });
  const events = [];
  embedder.subscribe((e) => events.push(e));
  embedder.activateMediatedConnector(
    MODEL_RUNTIME_CONNECTOR,
    MODEL_RUNTIME_CONNECTOR_VERSION,
    exactModelMediatedConnector(host, { allowedClassifications: ["public"] })
  );

  async function invoke(capability, input) {
    const from = events.length;
    const t0 = performance.now();
    const outcome = await embedder.submitAsync(capability, input);
    const ms = Math.round(performance.now() - t0);
    const mine = events.slice(from);
    const terminal = mine.find((e) => e.event_type === "capability_result" || e.event_type === "error");
    const output = terminal?.event_type === "capability_result" ? (terminal.data?.output ?? terminal.data) : null;
    const error = terminal?.event_type === "error" ? (terminal.data?.error ?? terminal.data) : outcome.error;
    return {
      submit_status: outcome.status,
      events: mine.map((e) => e.event_type),
      output,
      error: error ?? null,
      ms,
    };
  }

  const results = [];
  for (const sc of spec.scenarios) {
    const t0 = performance.now();
    // Apply live package status map on the running host
    if (sc.package_status === "active") {
      host.setPackageStatus({});
    } else {
      host.setPackageStatus({
        [vector.pin.digest]: {
          status: sc.package_status,
          reason: sc.status_reason,
        },
      });
    }
    const hostRightsRecord = host.modelRightsRecord(vector.pin.digest) ?? null;

    const vecCase = vector.cases[sc.case_index];
    const stagedRef = host.io.stageModelInput(unhex(vecCase.input_frame_hex), 4096);
    const step1Input = { ...baseInput, input_ref: stagedRef };

    // Step 1: model/model.execute@1.0.0
    const s1 = await invoke("model.execute", step1Input);
    const s1Ok = s1.output?.status === "ok";
    const outputFrameHex = s1Ok && s1.output?.output_ref
      ? hex(host.io.readModelOutput(s1.output.output_ref, step1Input.max_output_bytes))
      : null;
    const tensorSha256 = outputFrameHex ? await sha256Hex(unhex(outputFrameHex)) : null;
    const tensorMatchesVector = outputFrameHex === vecCase.output_frame_hex;
    const decoded = outputFrameHex ? decodeLogits(outputFrameHex) : null;
    const modelEvidence = s1.output?.model_evidence ?? null;
    const s1ErrorCode = s1Ok
      ? null
      : (s1.output?.error?.code ?? s1.error?.code ?? s1.output?.reason ?? "error");
    const s1ErrorReason = s1Ok
      ? null
      : (s1.output?.reason ?? s1.output?.error?.reason ?? s1.error?.code ?? s1ErrorCode);
    const s1ErrorMsg = s1Ok
      ? null
      : trim(s1.output?.error?.message ?? s1.error?.message ?? JSON.stringify(s1.output ?? s1.error));

    const step1 = {
      step: 1,
      capability: spec.capabilities.step1,
      executed: true,
      status: s1Ok ? "ok" : "error",
      ms: s1.ms,
      tensor_bytes: outputFrameHex ? outputFrameHex.length / 2 : 0,
      tensor_sha256: tensorSha256,
      tensor_matches_signed_vector: tensorMatchesVector,
      decoded_digit: decoded?.label ?? null,
      score_millis: decoded?.score_millis ?? null,
      model_evidence: modelEvidence,
      host_rights_record: hostRightsRecord,
      package_status: modelEvidence?.status ?? hostRightsRecord?.status ?? sc.package_status,
      deprecation_warning:
        (modelEvidence?.status ?? hostRightsRecord?.status) === "deprecated"
          ? (modelEvidence?.status_reason ?? hostRightsRecord?.status_reason ?? sc.status_reason)
          : null,
      error_code: s1ErrorCode,
      error_reason: s1ErrorReason,
      error_message: s1ErrorMsg,
    };

    let step2 = { step: 2, capability: spec.capabilities.step2, executed: false, status: "skipped", ms: 0 };
    let step3 = { step: 3, capability: spec.capabilities.step3, executed: false, status: "skipped", ms: 0 };
    let step4 = { step: 4, capability: spec.capabilities.step4, executed: false, status: "skipped", ms: 0 };

    let amountCad = null;
    let authorized = false;
    let formattedAmount = null;
    let finalOutcome = "killed_at_step1";

    if (s1Ok && decoded) {
      // Step 2: classification/classification.outcome-resolve@1.1.0
      const step2Input = {
        evidence: {
          id: `${sc.cheque_id}-d1`,
          compatible: true,
          score_millis: decoded.score_millis,
          label: String(decoded.label),
        },
        candidate: { label: String(decoded.label), status: "expected" },
        policy: spec.read_policy,
      };
      const s2 = await invoke("classification.outcome-resolve", step2Input);
      const s2Ok = Boolean(s2.output && !s2.error);
      step2 = {
        step: 2,
        capability: spec.capabilities.step2,
        executed: true,
        status: s2Ok ? "ok" : "error",
        ms: s2.ms,
        state: s2.output?.state ?? null,
        reason: s2.output?.reason ?? null,
        output_sha256: s2.output ? await sha256Hex(stable(s2.output)) : null,
      };

      // Step 3: core/core.authorize@1.2.0
      amountCad = decoded.label * sc.multiplier;
      const resourceType =
        step2.state !== "provisional"
          ? "cheque.unknown"
          : amountCad > spec.policy_limit_cad
            ? "cheque.over_limit"
            : "cheque.within_limit";
      const step3Input = {
        principal: spec.principal,
        action: "cheque.deposit",
        resource: {
          type: resourceType,
          id: sc.cheque_id,
          attributes: {
            tenant_id: spec.tenant,
            amount_cad: amountCad,
            payee: sc.payee,
            model_status: step1.package_status,
          },
        },
        context: { channel: "mobile-app" },
        policy: spec.deposit_policy,
      };
      const s3 = await invoke("core.authorize", step3Input);
      const decision = s3.output?.decision ?? "deny";
      authorized = decision === "allow";
      step3 = {
        step: 3,
        capability: spec.capabilities.step3,
        executed: true,
        status: s3.output && !s3.error ? "ok" : "error",
        ms: s3.ms,
        resource_type: resourceType,
        decision,
        matched_rule: s3.output?.matched_rules?.[0]?.rule_id ?? s3.output?.reason_code ?? null,
        obligations: s3.output?.obligations ?? [],
        output_sha256: s3.output ? await sha256Hex(stable(s3.output)) : null,
      };

      if (authorized) {
        // Step 4: formatting/formatting.format-currency@1.2.0
        const step4Input = {
          amount: amountCad,
          currency_code: spec.currency_code,
          locale: spec.locale,
        };
        const s4 = await invoke("formatting.format-currency", step4Input);
        formattedAmount = s4.output?.formatted ?? null;
        step4 = {
          step: 4,
          capability: spec.capabilities.step4,
          executed: true,
          status: s4.output && !s4.error ? "ok" : "error",
          ms: s4.ms,
          formatted: formattedAmount,
          output_sha256: s4.output ? await sha256Hex(stable(s4.output)) : null,
        };
        finalOutcome = step1.package_status === "deprecated" ? "approved_with_deprecation" : "approved";
      } else {
        finalOutcome = "policy_denied";
      }
    }

    const steps = [step1, step2, step3, step4];
    const downstreamExecuted = steps.slice(1).filter((s) => s.executed).length;
    const rec = {
      id: sc.id,
      title: sc.title,
      requested_package_status: sc.package_status,
      cheque_id: sc.cheque_id,
      payee: sc.payee,
      amount_cad: amountCad,
      authorized,
      formatted_amount: formattedAmount,
      outcome: finalOutcome,
      expected_outcome: sc.expected_outcome,
      passed: finalOutcome === sc.expected_outcome,
      steps_executed: steps.filter((s) => s.executed).length,
      downstream_invocations: downstreamExecuted,
      ms: Math.round(performance.now() - t0),
      steps,
    };
    results.push(rec);
    onScenario(rec);
  }

  host.shutdown?.();
  return {
    host_id: hostId,
    host: hostLabel,
    sdk: "traverse-embedder-web@0.17.1",
    platform,
    generated_at: new Date().toISOString(),
    model_pin: vector.pin,
    capabilities: spec.capabilities,
    scenarios: results,
  };
}
