//! Native Rust host for "One workflow, every host" (Traverse v0.17.1).
//! Runs the exact same 4-step composed workflow across all 4 scenarios using published
//! crates.io traverse-runtime 0.17.1 (ExactModelHostConnector + ExactModelMediatedConnector +
//! WasmExecutor) over the 4 catalog WASM modules and signed ONNX model package.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use traverse_contracts::ConnectorRequirement;
use traverse_runtime::exact_model::{
    ExactModelHostConnector, ExactModelPin, ExecutionPolicy, ModelUsage, PackageStatus,
    PackageStatusEntry, PlacementPolicy, TrustedModelKeys,
};
use traverse_runtime::executor::{MediatedConnectorContext, WasmExecutor};
use traverse_runtime::host_connector_dispatch::MODEL_RUNTIME_CONNECTOR;
use traverse_runtime::model_runtime_mediated::{
    ExactModelMediatedConnector, MODEL_RUNTIME_CONNECTOR_VERSION,
};

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_decode(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex_encode(&hasher.finalize())
}

fn stable_json(v: &Value) -> String {
    match v {
        Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(stable_json).collect();
            format!("[{}]", parts.join(","))
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|k| format!("{}:{}", serde_json::to_string(k).unwrap(), stable_json(&map[k])))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        _ => serde_json::to_string(v).unwrap(),
    }
}

fn decode_logits(frame: &[u8]) -> (usize, i64) {
    let mut logits = [0f32; 10];
    for i in 0..10 {
        let off = 16 + i * 4;
        logits[i] = f32::from_le_bytes([frame[off], frame[off + 1], frame[off + 2], frame[off + 3]]);
    }
    let max_l = logits.iter().cloned().fold(f32::NEG_INFINITY, f32::max);
    let exps: Vec<f64> = logits.iter().map(|&x| ((x - max_l) as f64).exp()).collect();
    let sum: f64 = exps.iter().sum();
    let mut best_idx = 0usize;
    let mut best_p = -1.0f64;
    for (i, &e) in exps.iter().enumerate() {
        let p = e / sum;
        if p > best_p {
            best_p = p;
            best_idx = i;
        }
    }
    (best_idx, (best_p * 1000.0).floor() as i64)
}

fn trim(s: &str, max: usize) -> String {
    if s.chars().count() > max {
        s.chars().take(max).collect::<String>() + "..."
    } else {
        s.to_string()
    }
}

fn main() {
    let root = PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| "..".to_string()));
    let spec: Value = serde_json::from_str(
        &fs::read_to_string(root.join("conformance/scenarios.json")).expect("read scenarios"),
    )
    .expect("parse scenarios");
    let vector: Value = serde_json::from_str(
        &fs::read_to_string(root.join("published/package/vector.json")).expect("read vector"),
    )
    .expect("parse vector");
    let base_input: Value = serde_json::from_str(
        &fs::read_to_string(root.join("published/input.json")).expect("read input"),
    )
    .expect("parse input");

    let manifest_bytes = fs::read(root.join("published/package/model.manifest.json")).expect("manifest");
    let model_wasm = fs::read(root.join("published/package/model.wasm")).expect("model.wasm");
    let sig_bytes = fs::read(root.join("published/package/model.sig.json")).expect("model.sig.json");

    let cap1_wasm = fs::read(root.join("bundle/components/model.execute/model-execute-agent.wasm")).expect("cap1");
    let cap2_wasm = fs::read(root.join("bundle/components/classification.outcome-resolve/outcome-resolve.wasm")).expect("cap2");
    let cap3_wasm = fs::read(root.join("bundle/components/core.authorize/core-authorize.wasm")).expect("cap3");
    let cap4_wasm = fs::read(root.join("bundle/components/formatting.format-currency/format-currency-agent.wasm")).expect("cap4");

    let pin: ExactModelPin = serde_json::from_value(vector["pin"].clone()).expect("pin");
    let digest = vector["pin"]["digest"].as_str().unwrap().to_string();

    let mut keys = TrustedModelKeys::new();
    let pk_bytes = hex_decode(vector["trusted_public_key_hex"].as_str().unwrap());
    let pk_arr: [u8; 32] = pk_bytes.try_into().expect("32-byte key");
    keys.trust(&pk_arr).expect("trust key");

    let mut host = ExactModelHostConnector::new(vec![pin], keys);
    host.model_usage = Some(ModelUsage::NonCommercial);
    host.policies.insert(
        "policy:default-wasm-cpu".to_string(),
        ExecutionPolicy {
            policy_ref: "policy:default-wasm-cpu".to_string(),
            allowed_classifications: vec!["public".to_string()],
            max_output_bytes: 56,
            ..ExecutionPolicy::default()
        },
    );
    let placement_policy = PlacementPolicy {
        policy_ref: "policy:default-wasm-cpu".to_string(),
        ..PlacementPolicy::default()
    };
    host.register_package(&manifest_bytes, model_wasm, &sig_bytes, &placement_policy)
        .expect("register package");

    let mediated = Arc::new(ExactModelMediatedConnector::new(host));
    let executor = WasmExecutor::new().expect("wasmtime executor");
    let policy_limit = spec["policy_limit_cad"].as_i64().unwrap();

    let mut results = Vec::new();
    for sc in spec["scenarios"].as_array().unwrap() {
        let t_sc = Instant::now();
        let sc_id = sc["id"].as_str().unwrap();
        let title = sc["title"].as_str().unwrap();
        let pkg_status = sc["package_status"].as_str().unwrap();
        let status_reason = sc["status_reason"].as_str().unwrap_or("");
        let case_idx = sc["case_index"].as_u64().unwrap() as usize;
        let cheque_id = sc["cheque_id"].as_str().unwrap();
        let payee = sc["payee"].as_str().unwrap();
        let multiplier = sc["multiplier"].as_i64().unwrap();
        let expected_outcome = sc["expected_outcome"].as_str().unwrap();

        // Flip package status live on the running host
        mediated
            .with_host_mut(|h| match pkg_status {
                "active" => h.set_package_status(std::iter::empty::<(String, PackageStatusEntry)>()),
                "deprecated" => h.set_package_status([(
                    digest.clone(),
                    PackageStatusEntry {
                        status: PackageStatus::Deprecated,
                        reason: status_reason.to_string(),
                    },
                )]),
                "revoked" => h.set_package_status([(
                    digest.clone(),
                    PackageStatusEntry {
                        status: PackageStatus::Revoked,
                        reason: status_reason.to_string(),
                    },
                )]),
                _ => panic!("unknown status {pkg_status}"),
            })
            .expect("set_package_status");

        let vec_case = &vector["cases"][case_idx];
        let in_bytes = hex_decode(vec_case["input_frame_hex"].as_str().unwrap());
        let expected_out_hex = vec_case["output_frame_hex"].as_str().unwrap();
        let input_ref = mediated
            .with_host_mut(|h| h.io.stage_model_input(&in_bytes, 4096).expect("stage"))
            .expect("stage lock");

        let mut step1_input = base_input.clone();
        step1_input["input_ref"] = json!(input_ref);

        let t1 = Instant::now();
        let s1_exec = executor.run_bytes_with_mediated_connectors(
            &cap1_wasm,
            &step1_input,
            "model.execute",
            MediatedConnectorContext {
                declared_requirements: vec![ConnectorRequirement {
                    connector_id: MODEL_RUNTIME_CONNECTOR.to_string(),
                    version: MODEL_RUNTIME_CONNECTOR_VERSION.to_string(),
                }],
                activated_connectors: vec![mediated.activated()],
            },
        );
        let s1_ms = t1.elapsed().as_millis() as u64;

        let mut s1_ok = false;
        let mut out_frame_hex: Option<String> = None;
        let mut tensor_sha: Option<String> = None;
        let mut tensor_match = false;
        let mut decoded: Option<(usize, i64)> = None;
        let mut model_evidence: Value = Value::Null;
        let mut err_code: Option<String> = None;
        let mut err_reason: Option<String> = None;
        let mut err_msg: Option<String> = None;

        match s1_exec {
            Ok(out_wrap) => {
                let out = out_wrap.value;
                if out["status"] == json!("ok") {
                    s1_ok = true;
                    model_evidence = out["model_evidence"].clone();
                    if let Some(oref) = out["output_ref"].as_str() {
                        if let Ok(Some(bytes)) = mediated.with_host_mut(|h| h.io.read_model_output(oref, 56).ok()) {
                            let hhex = hex_encode(&bytes);
                            tensor_sha = Some(sha256_hex(&bytes));
                            tensor_match = hhex == expected_out_hex;
                            decoded = Some(decode_logits(&bytes));
                            out_frame_hex = Some(hhex);
                        }
                    }
                } else {
                    let e = &out["error"];
                    let code = e["code"].as_str().or_else(|| out["reason"].as_str()).unwrap_or("error").to_string();
                    let reason = out["reason"].as_str().or_else(|| e["reason"].as_str()).unwrap_or(&code).to_string();
                    let msg = e["message"].as_str().or_else(|| out["message"].as_str()).map(|s| trim(s, 260)).unwrap_or_else(|| trim(&out.to_string(), 260));
                    err_code = Some(code);
                    err_reason = Some(reason);
                    err_msg = Some(msg);
                }
            }
            Err(e) => {
                err_code = Some("runtime_error".to_string());
                err_reason = Some("runtime_error".to_string());
                err_msg = Some(trim(&format!("{e:?}"), 260));
            }
        }

        let obs_status = model_evidence["status"]
            .as_str()
            .unwrap_or(pkg_status)
            .to_string();
        let dep_warn = if obs_status == "deprecated" {
            model_evidence["status_reason"]
                .as_str()
                .map(|s| s.to_string())
                .or_else(|| Some(status_reason.to_string()))
        } else {
            None
        };

        let step1 = json!({
            "step": 1,
            "capability": spec["capabilities"]["step1"],
            "executed": true,
            "status": if s1_ok { "ok" } else { "error" },
            "ms": s1_ms,
            "tensor_bytes": out_frame_hex.as_ref().map(|h| h.len() / 2).unwrap_or(0),
            "tensor_sha256": tensor_sha,
            "tensor_matches_signed_vector": tensor_match,
            "decoded_digit": decoded.map(|d| d.0),
            "score_millis": decoded.map(|d| d.1),
            "model_evidence": model_evidence,
            "package_status": obs_status,
            "deprecation_warning": dep_warn,
            "error_code": err_code,
            "error_reason": err_reason,
            "error_message": err_msg,
        });

        let mut step2 = json!({ "step": 2, "capability": spec["capabilities"]["step2"], "executed": false, "status": "skipped", "ms": 0 });
        let mut step3 = json!({ "step": 3, "capability": spec["capabilities"]["step3"], "executed": false, "status": "skipped", "ms": 0 });
        let mut step4 = json!({ "step": 4, "capability": spec["capabilities"]["step4"], "executed": false, "status": "skipped", "ms": 0 });

        let mut amount_cad: Option<i64> = None;
        let mut authorized = false;
        let mut formatted_amount: Option<String> = None;
        let mut final_outcome = "killed_at_step1".to_string();

        if s1_ok {
            if let Some((digit, score_millis)) = decoded {
                // Step 2: classification.outcome-resolve@1.1.0
                let step2_input = json!({
                    "evidence": {
                        "id": format!("{cheque_id}-d1"),
                        "compatible": true,
                        "score_millis": score_millis,
                        "label": digit.to_string(),
                    },
                    "candidate": { "label": digit.to_string(), "status": "expected" },
                    "policy": spec["read_policy"],
                });
                let t2 = Instant::now();
                let s2_out = executor
                    .run_bytes(&cap2_wasm, &step2_input)
                    .expect("step2");
                let s2_ms = t2.elapsed().as_millis() as u64;
                let state = s2_out["state"].as_str().unwrap_or("unknown").to_string();
                step2 = json!({
                    "step": 2,
                    "capability": spec["capabilities"]["step2"],
                    "executed": true,
                    "status": "ok",
                    "ms": s2_ms,
                    "state": state,
                    "reason": s2_out["reason"],
                    "output_sha256": sha256_hex(stable_json(&s2_out).as_bytes()),
                });

                // Step 3: core.authorize@1.2.0
                let amt = (digit as i64) * multiplier;
                amount_cad = Some(amt);
                let resource_type = if state != "provisional" {
                    "cheque.unknown"
                } else if amt > policy_limit {
                    "cheque.over_limit"
                } else {
                    "cheque.within_limit"
                };
                let step3_input = json!({
                    "principal": spec["principal"],
                    "action": "cheque.deposit",
                    "resource": {
                        "type": resource_type,
                        "id": cheque_id,
                        "attributes": {
                            "tenant_id": spec["tenant"],
                            "amount_cad": amt,
                            "payee": payee,
                            "model_status": obs_status,
                        }
                    },
                    "context": { "channel": "mobile-app" },
                    "policy": spec["deposit_policy"],
                });
                let t3 = Instant::now();
                let s3_out = executor
                    .run_bytes(&cap3_wasm, &step3_input)
                    .expect("step3");
                let s3_ms = t3.elapsed().as_millis() as u64;
                let decision = s3_out["decision"].as_str().unwrap_or("deny").to_string();
                authorized = decision == "allow";
                let matched_rule = s3_out["matched_rules"][0]["rule_id"]
                    .as_str()
                    .or_else(|| s3_out["reason_code"].as_str())
                    .map(|s| s.to_string());
                step3 = json!({
                    "step": 3,
                    "capability": spec["capabilities"]["step3"],
                    "executed": true,
                    "status": "ok",
                    "ms": s3_ms,
                    "resource_type": resource_type,
                    "decision": decision,
                    "matched_rule": matched_rule,
                    "obligations": s3_out["obligations"],
                    "output_sha256": sha256_hex(stable_json(&s3_out).as_bytes()),
                });

                if authorized {
                    // Step 4: formatting.format-currency@1.2.0
                    let step4_input = json!({
                        "amount": amt,
                        "currency_code": spec["currency_code"],
                        "locale": spec["locale"],
                    });
                    let t4 = Instant::now();
                    let s4_out = executor
                        .run_bytes(&cap4_wasm, &step4_input)
                        .expect("step4");
                    let s4_ms = t4.elapsed().as_millis() as u64;
                    let fmt_str = s4_out["formatted"].as_str().map(|s| s.to_string());
                    formatted_amount = fmt_str.clone();
                    step4 = json!({
                        "step": 4,
                        "capability": spec["capabilities"]["step4"],
                        "executed": true,
                        "status": "ok",
                        "ms": s4_ms,
                        "formatted": fmt_str,
                        "output_sha256": sha256_hex(stable_json(&s4_out).as_bytes()),
                    });
                    final_outcome = if obs_status == "deprecated" {
                        "approved_with_deprecation".to_string()
                    } else {
                        "approved".to_string()
                    };
                } else {
                    final_outcome = "policy_denied".to_string();
                }
            }
        }

        let steps = vec![step1.clone(), step2, step3, step4];
        let executed_count = steps.iter().filter(|s| s["executed"] == json!(true)).count();
        let downstream = steps[1..].iter().filter(|s| s["executed"] == json!(true)).count();
        let sc_ms = t_sc.elapsed().as_millis() as u64;

        println!(
            "{sc_id:22} outcome={final_outcome:26} steps={executed_count}/4 downstream={downstream} pkg_status={obs_status:10} tensor={} err={} fmt={} ({sc_ms}ms)",
            tensor_sha.as_deref().map(|s| &s[..12]).unwrap_or("-"),
            err_reason.as_deref().unwrap_or("-"),
            formatted_amount.as_deref().unwrap_or("-")
        );

        results.push(json!({
            "id": sc_id,
            "title": title,
            "requested_package_status": pkg_status,
            "cheque_id": cheque_id,
            "payee": payee,
            "amount_cad": amount_cad,
            "authorized": authorized,
            "formatted_amount": formatted_amount,
            "outcome": final_outcome,
            "expected_outcome": expected_outcome,
            "passed": final_outcome == expected_outcome,
            "steps_executed": executed_count,
            "downstream_invocations": downstream,
            "ms": sc_ms,
            "steps": steps,
        }));
    }

    let proof = json!({
        "host_id": "native",
        "host": "Native Rust (crates.io traverse-runtime 0.17.1 + WasmExecutor + ExactModelMediatedConnector)",
        "sdk": "traverse-runtime@0.17.1",
        "platform": "native",
        "architecture_note": "traverse-embedder 0.17.1 BundleEmbedder does not yet expose activate_mediated_connector; Native Rust therefore runs traverse-runtime 0.17.1 ExactModelHostConnector + ExactModelMediatedConnector + WasmExecutor directly over the 4 catalog WASM modules and signed ONNX model package.",
        "model_pin": vector["pin"],
        "capabilities": spec["capabilities"],
        "scenarios": results,
    });
    fs::write(
        root.join("proof/native.json"),
        serde_json::to_string_pretty(&proof).unwrap() + "\n",
    )
    .expect("write proof/native.json");
}
