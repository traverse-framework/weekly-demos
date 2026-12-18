//! Native Rust host for "same model, same refusal" (Traverse v0.17.1).
//! Uses ONLY published crates.io traverse-runtime 0.17.1, traverse-contracts 0.17.1,
//! and traverse-embedder 0.17.1.
//!
//! Honest architecture note: traverse-embedder 0.17.1's BundleEmbedder does not yet expose
//! activate_mediated_connector (unlike traverse-embedder-web@0.17.1). Native Rust hosts therefore
//! use traverse-runtime 0.17.1's ExactModelHostConnector + ExactModelMediatedConnector +
//! WasmExecutor for governed model.execute, and BundleEmbedder for bundle-level
//! integrity (tampered capability WASM) and lifecycle (call after shutdown).

use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use traverse_contracts::ConnectorRequirement;
use traverse_embedder::{BundleEmbedder, EmbedderConfig, SecurityPosture, TraverseEmbedderApi};
use traverse_runtime::exact_model::{
    ExactModelHostConnector, ExactModelPin, ExecutionPolicy, ModelUsage, PackageStatus,
    PackageStatusEntry, PlacementPolicy, TrustedModelKeys,
};
use traverse_runtime::executor::{MediatedConnectorContext, WasmExecutor};
use traverse_runtime::host_connector_dispatch::{MODEL_RUNTIME_CONNECTOR, ModelFailureReason};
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

fn flip_hex_first_byte(s: &str) -> String {
    let mut b = hex_decode(s);
    if let Some(first) = b.first_mut() {
        *first ^= 0x01;
    }
    hex_encode(&b)
}

fn reason_str(r: Option<ModelFailureReason>) -> Option<String> {
    r.and_then(|v| serde_json::to_value(v).ok())
        .and_then(|v| v.as_str().map(|s| s.to_string()))
}

fn trim(s: &str, max: usize) -> String {
    if s.chars().count() > max {
        s.chars().take(max).collect::<String>() + "..."
    } else {
        s.to_string()
    }
}

fn lower_debug<T: std::fmt::Debug>(v: T) -> String {
    let s = format!("{v:?}");
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if c.is_uppercase() && i > 0 {
            out.push('_');
        }
        out.extend(c.to_lowercase());
    }
    out
}

fn main() {
    let root = PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| "..".to_string()));
    let pack: Value = serde_json::from_str(
        &fs::read_to_string(root.join("conformance/model-refusals.json")).expect("read pack"),
    )
    .expect("parse pack");
    let vector: Value = serde_json::from_str(
        &fs::read_to_string(root.join("published/package/vector.json")).expect("read vector"),
    )
    .expect("parse vector");
    let base_input: Value = serde_json::from_str(
        &fs::read_to_string(root.join("published/input.json")).expect("read input"),
    )
    .expect("parse input");
    let manifest_bytes = fs::read(root.join("published/package/model.manifest.json")).expect("manifest");
    let wasm_bytes = fs::read(root.join("published/package/model.wasm")).expect("model.wasm");
    let sig_bytes = fs::read(root.join("published/package/model.sig.json")).expect("model.sig.json");
    let sig_json: Value = serde_json::from_slice(&sig_bytes).expect("parse sig");
    let cap_wasm = fs::read(root.join("bundle/components/model.execute/model-execute-agent.wasm"))
        .expect("cap wasm");

    let executor = WasmExecutor::new().expect("wasmtime executor");
    let mut results = Vec::new();

    for c in pack["cases"].as_array().expect("cases") {
        let id = c["id"].as_str().unwrap();
        let group = c["group"].as_str().unwrap();
        let expect = c["expect"].as_str().unwrap();
        let expected_reason = c["expected_reason"].clone();
        let op = c["op"].as_str().unwrap();
        let t0 = Instant::now();

        if op == "tampered_bundle" {
            let mut cfg = EmbedderConfig::new(root.join("bundle-tampered/app.manifest.json"));
            cfg.security = SecurityPosture::Development;
            let rec = match BundleEmbedder::init(cfg) {
                Ok(_) => json!({
                    "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                    "stage": "init", "registration_reason": null, "submit_status": "accepted",
                    "code": "ok", "reason": null, "message": "FAIL OPEN: accepted tampered bundle",
                    "output_match": false, "output_frame_hex": null, "model_evidence": null,
                    "ms": t0.elapsed().as_millis() as u64
                }),
                Err(err) => {
                    let msg = trim(&err.message, 260);
                    let code = lower_debug(err.code);
                    let reason = if msg.to_lowercase().contains("digest") { "digest_mismatch" } else { &code };
                    json!({
                        "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                        "stage": "init", "registration_reason": null, "submit_status": "init_error",
                        "code": code, "reason": reason, "message": msg,
                        "output_match": false, "output_frame_hex": null, "model_evidence": null,
                        "ms": t0.elapsed().as_millis() as u64
                    })
                }
            };
            println!("{id:32} {:16} reason={}", rec["stage"].as_str().unwrap_or("-"), rec["reason"].as_str().unwrap_or("-"));
            results.push(rec);
            continue;
        }

        if op == "after_shutdown" {
            let mut cfg = EmbedderConfig::new(root.join("bundle/app.manifest.json"));
            cfg.security = SecurityPosture::Development;
            let rec = match BundleEmbedder::init(cfg) {
                Ok(mut emb) => {
                    let _ = emb.shutdown();
                    let out = emb.submit("model.execute", &base_input.to_string());
                    if let Some(err) = out.error {
                        let code = lower_debug(err.code);
                        json!({
                            "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                            "stage": "submit_rejected", "registration_reason": null, "submit_status": "rejected",
                            "code": code, "reason": code, "message": trim(&err.message, 260),
                            "output_match": false, "output_frame_hex": null, "model_evidence": null,
                            "ms": t0.elapsed().as_millis() as u64
                        })
                    } else {
                        json!({
                            "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                            "stage": "completed", "registration_reason": null, "submit_status": "accepted",
                            "code": "ok", "reason": null, "message": "FAIL OPEN after shutdown",
                            "output_match": false, "output_frame_hex": null, "model_evidence": null,
                            "ms": t0.elapsed().as_millis() as u64
                        })
                    }
                }
                Err(err) => json!({
                    "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                    "stage": "init", "registration_reason": null, "submit_status": "init_error",
                    "code": lower_debug(err.code), "reason": lower_debug(err.code), "message": trim(&err.message, 260),
                    "output_match": false, "output_frame_hex": null, "model_evidence": null,
                    "ms": t0.elapsed().as_millis() as u64
                }),
            };
            println!("{id:32} {:16} reason={}", rec["stage"].as_str().unwrap_or("-"), rec["reason"].as_str().unwrap_or("-"));
            results.push(rec);
            continue;
        }

        let mut pin_val = vector["pin"].clone();
        if op == "pin_mismatch" {
            pin_val["digest"] = c["pin_digest"].clone();
        } else if op == "rights_mismatch" {
            pin_val["rights"]["license_id"] = json!("MIT");
        }
        let pin: ExactModelPin = serde_json::from_value(pin_val).expect("pin");
        let digest = vector["pin"]["digest"].as_str().unwrap().to_string();

        let mut keys = TrustedModelKeys::new();
        if op != "untrusted" {
            let pk_bytes = hex_decode(vector["trusted_public_key_hex"].as_str().unwrap());
            let pk_arr: [u8; 32] = pk_bytes.try_into().expect("32-byte key");
            keys.trust(&pk_arr).expect("trust key");
        }

        let mut host = ExactModelHostConnector::new(vec![pin], keys);
        if op != "no_usage" {
            host.model_usage = Some(ModelUsage::NonCommercial);
        }
        host.policies.insert(
            "policy:default-wasm-cpu".to_string(),
            ExecutionPolicy {
                policy_ref: "policy:default-wasm-cpu".to_string(),
                allowed_classifications: vec!["public".to_string()],
                max_output_bytes: 56,
                ..ExecutionPolicy::default()
            },
        );

        let pkg_wasm = if op == "tamper_model_wasm" {
            let mut b = wasm_bytes.clone();
            let last = b.len() - 1;
            b[last] ^= 1;
            b
        } else {
            wasm_bytes.clone()
        };

        let pkg_sig = if op == "tamper_sig" {
            let mut s = sig_json.clone();
            let flipped = flip_hex_first_byte(s["signature"].as_str().unwrap());
            s["signature"] = json!(flipped);
            serde_json::to_vec(&s).unwrap()
        } else {
            sig_bytes.clone()
        };

        let policy = PlacementPolicy {
            policy_ref: "policy:default-wasm-cpu".to_string(),
            ..PlacementPolicy::default()
        };
        let reg_reason = host
            .register_package(&manifest_bytes, pkg_wasm, &pkg_sig, &policy)
            .err()
            .and_then(|e| reason_str(e.reason));

        if op == "revoke" {
            host.set_package_status([(
                digest.clone(),
                PackageStatusEntry {
                    status: PackageStatus::Revoked,
                    reason: "demo-kill-switch".to_string(),
                },
            )]);
        }

        let frame_hex = if op == "bad_frame" {
            c["bad_frame_hex"].as_str().unwrap()
        } else {
            let idx = c["case_index"].as_u64().unwrap_or(0) as usize;
            vector["cases"][idx]["input_frame_hex"].as_str().unwrap()
        };
        let frame_bytes = hex_decode(frame_hex);
        let input_ref = host
            .io
            .stage_model_input(&frame_bytes, 4096)
            .expect("stage input");

        let mut req = base_input.clone();
        req["input_ref"] = json!(input_ref);
        if op == "missing_model_ref" {
            req.as_object_mut().unwrap().remove("model_ref");
        }

        let mediated = Arc::new(ExactModelMediatedConnector::new(host));
        let activated = if op == "unbound" {
            Vec::new()
        } else {
            vec![mediated.activated()]
        };

        let exec_res = executor.run_bytes_with_mediated_connectors(
            &cap_wasm,
            &req,
            "model.execute",
            MediatedConnectorContext {
                declared_requirements: vec![ConnectorRequirement {
                    connector_id: MODEL_RUNTIME_CONNECTOR.to_string(),
                    version: MODEL_RUNTIME_CONNECTOR_VERSION.to_string(),
                }],
                activated_connectors: activated,
            },
        );

        let rec = match exec_res {
            Ok(out_wrap) => {
                let out = out_wrap.value;
                if out["status"] == json!("ok") {
                    let idx = c["case_index"].as_u64().unwrap_or(0) as usize;
                    let expected_hex = vector["cases"][idx]["output_frame_hex"].as_str().unwrap();
                    let actual_hex = out["output_ref"].as_str().and_then(|oref| {
                        mediated
                            .with_host_mut(|h| h.io.read_model_output(oref, 56).ok().map(|b| hex_encode(&b)))
                            .ok()
                            .flatten()
                    });
                    let matched = actual_hex.as_deref() == Some(expected_hex);
                    json!({
                        "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                        "stage": "completed", "registration_reason": reg_reason, "submit_status": "accepted",
                        "code": "ok", "reason": null, "message": null,
                        "output_match": matched, "output_frame_hex": actual_hex,
                        "model_evidence": out["model_evidence"],
                        "placement_evidence": out.get("placement_evidence").cloned(),
                        "ms": t0.elapsed().as_millis() as u64
                    })
                } else {
                    let err_obj = &out["error"];
                    let code = err_obj["code"].as_str()
                        .or_else(|| out["reason"].as_str())
                        .unwrap_or("error");
                    let reason = out["reason"].as_str()
                        .or_else(|| err_obj["reason"].as_str())
                        .or(reg_reason.as_deref())
                        .or(Some(code));
                    let msg = err_obj["message"].as_str()
                        .or_else(|| out["message"].as_str())
                        .map(|s| trim(s, 260))
                        .unwrap_or_else(|| trim(&out.to_string(), 260));
                    json!({
                        "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                        "stage": "capability_error", "registration_reason": reg_reason, "submit_status": "accepted",
                        "code": code, "reason": reason, "message": msg,
                        "output_match": false, "output_frame_hex": null, "model_evidence": null,
                        "ms": t0.elapsed().as_millis() as u64
                    })
                }
            }
            Err(err) => {
                let msg = trim(&format!("{err:?}"), 260);
                let code = if msg.to_lowercase().contains("invalid") || msg.to_lowercase().contains("missing") || msg.to_lowercase().contains("model_ref") {
                    "invalid_input"
                } else {
                    "runtime_error"
                };
                json!({
                    "id": id, "group": group, "expect": expect, "expected_reason": expected_reason,
                    "stage": "runtime_error", "registration_reason": reg_reason, "submit_status": "error",
                    "code": code, "reason": reg_reason.as_deref().unwrap_or(code), "message": msg,
                    "output_match": false, "output_frame_hex": null, "model_evidence": null,
                    "ms": t0.elapsed().as_millis() as u64
                })
            }
        };

        println!(
            "{id:32} {:16} reg={:18} reason={:24} code={:20} match={} ({}ms)",
            rec["stage"].as_str().unwrap_or("-"),
            rec["registration_reason"].as_str().unwrap_or("-"),
            rec["reason"].as_str().unwrap_or("-"),
            rec["code"].as_str().unwrap_or("-"),
            rec["output_match"].as_bool().unwrap_or(false),
            rec["ms"].as_u64().unwrap_or(0)
        );
        results.push(rec);
    }

    let proof = json!({
        "host": "Native Rust (traverse-runtime 0.17.1 + traverse-embedder 0.17.1, Wasmtime)",
        "sdk": "traverse-runtime@0.17.1 + traverse-embedder@0.17.1",
        "platform": "local",
        "architecture_note": "traverse-embedder 0.17.1 BundleEmbedder does not yet expose activate_mediated_connector; model.execute cases run via traverse-runtime 0.17.1 ExactModelMediatedConnector + WasmExecutor, while bundle integrity (11) and shutdown (14) run via BundleEmbedder.",
        "results": results
    });
    fs::write(
        root.join("proof/native-rust.json"),
        serde_json::to_string_pretty(&proof).unwrap() + "
",
    )
    .expect("write proof/native-rust.json");
}
