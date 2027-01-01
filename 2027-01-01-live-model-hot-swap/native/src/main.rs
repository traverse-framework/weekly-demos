//! Native Rust hot-swap host on published crates.io traverse-runtime 0.17.1.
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

fn st(v: &Value) -> String { v.as_str().unwrap_or("").to_string() }
fn hex_encode(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{b:02x}")).collect() }
fn hex_decode(s: &str) -> Vec<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}
fn sha256_hex(bytes: &[u8]) -> String { hex_encode(&Sha256::digest(bytes)) }
fn stable_json(v: &Value) -> String {
    match v {
        Value::Array(arr) => format!("[{}]", arr.iter().map(stable_json).collect::<Vec<_>>().join(",")),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            format!("{{{}}}", keys.iter().map(|k| format!("{}:{}", serde_json::to_string(k).unwrap(), stable_json(&map[*k]))).collect::<Vec<_>>().join(","))
        }
        _ => serde_json::to_string(v).unwrap(),
    }
}
fn decode_logits(frame: &[u8]) -> (usize, i64) {
    let logits: Vec<f32> = (0..10).map(|i| {
        let o = 16 + i * 4;
        f32::from_le_bytes([frame[o], frame[o + 1], frame[o + 2], frame[o + 3]])
    }).collect();
    let max = logits.iter().cloned().fold(f32::NEG_INFINITY, f32::max);
    let exps: Vec<f64> = logits.iter().map(|&x| ((x - max) as f64).exp()).collect();
    let sum: f64 = exps.iter().sum();
    let mut best = 0;
    let mut best_p = -1.0;
    for (i, &e) in exps.iter().enumerate() {
        if e / sum > best_p { best = i; best_p = e / sum; }
    }
    (best, (best_p * 1000.0).floor() as i64)
}

fn register(m: &Arc<ExactModelMediatedConnector>, root: &PathBuf, models: &Value, name: &str, mutation: &str) -> Value {
    let p = &models["packages"][name];
    let t0 = Instant::now();
    let mut manifest = fs::read(root.join(st(&p["manifest_path"]))).expect("manifest");
    let mut wasm = fs::read(root.join(st(&p["wasm_path"]))).expect("wasm");
    let sig = fs::read(root.join(st(&p["signature_path"]))).expect("signature");
    if mutation == "tampered_manifest" { let i = manifest.len() - 2; manifest[i] ^= 1; }
    if mutation == "tampered_wasm" { let i = wasm.len() - 1; wasm[i] ^= 1; }
    let policy = PlacementPolicy { policy_ref: "policy:default-wasm-cpu".to_string(), ..PlacementPolicy::default() };
    let result = m.with_host_mut(|h| h.register_package(&manifest, wasm, &sig, &policy)).expect("lock");
    let ms = t0.elapsed().as_millis() as u64;
    match result {
        Ok(_) => json!({"package": name, "outcome": "accepted", "code": null, "reason": null, "ms": ms}),
        Err(e) => {
            let v = serde_json::to_value(&e).unwrap();
            let reason = if v["reason"].is_null() { v["code"].clone() } else { v["reason"].clone() };
            json!({"package": name, "outcome": "rejected", "code": v["code"], "reason": reason,
                   "message": e.message, "ms": ms})
        }
    }
}

fn main() {
    let started = Instant::now();
    let root = PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| ".".to_string()));
    let read = |p: &str| -> Value { serde_json::from_slice(&fs::read(root.join(p)).expect(p)).expect("json") };
    let spec = read("conformance/scenarios.json");
    let models = read("published/models.json");
    let base_input = read("published/input.json");
    let pkgs = &models["packages"];
    let cap1 = fs::read(root.join("bundle/components/model.execute/model-execute-agent.wasm")).unwrap();
    let cap2 = fs::read(root.join("bundle/components/classification.outcome-resolve/outcome-resolve.wasm")).unwrap();

    let pins: Vec<ExactModelPin> = pkgs.as_object().unwrap().values()
        .map(|p| serde_json::from_value(p["pin"].clone()).unwrap()).collect();
    let mut keys = TrustedModelKeys::new();
    let pk: [u8; 32] = hex_decode(&st(&models["trusted_public_key_hex"])).try_into().unwrap();
    keys.trust(&pk).expect("trust key");
    let mut host = ExactModelHostConnector::new(pins, keys);
    host.model_usage = Some(ModelUsage::Commercial);
    host.host_requires_commercial = true;
    host.policies.insert("policy:default-wasm-cpu".to_string(), ExecutionPolicy {
        policy_ref: "policy:default-wasm-cpu".to_string(),
        allowed_classifications: vec!["public".to_string()],
        max_output_bytes: 56,
        ..ExecutionPolicy::default()
    });
    let mediated = Arc::new(ExactModelMediatedConnector::new(host));
    let initial = register(&mediated, &root, &models, "v1", "");
    assert_eq!(initial["outcome"], json!("accepted"), "v1 registration failed: {initial}");
    let executor = WasmExecutor::new().expect("executor");
    let mut current = "v1".to_string();
    let mut results = Vec::new();

    for sc in spec["scenarios"].as_array().unwrap() {
        let t0 = Instant::now();
        let action = st(&sc["action"]);
        let mut registration = Value::Null;
        if action == "deprecate" || action == "revoke" {
            let (status, reason) = if action == "deprecate" {
                (PackageStatus::Deprecated, st(&spec["deprecation"]["reason"]))
            } else {
                (PackageStatus::Revoked, st(&spec["revocation"]["reason"]))
            };
            mediated.with_host_mut(|h| h.set_package_status([(
                st(&pkgs["v1"]["pin"]["digest"]),
                PackageStatusEntry { status, reason },
            )])).expect("status");
        } else if let Some(candidate) = sc["candidate"].as_str() {
            registration = register(&mediated, &root, &models, candidate, &action);
            if registration["outcome"] == json!("accepted") && action != "reregister_revoked" {
                let target = &spec["deprecation"]["replacement"];
                let pin = &pkgs[candidate]["pin"];
                if target["model_id"] == pin["model_id"] && target["version"] == pin["version"] && target["digest"] == pin["digest"] {
                    current = st(&spec["deprecation"]["replacement_package"]);
                }
            }
        }

        let route = st(&sc["route"]);
        let selected = if route == "current" { current.clone() } else { route };
        let pin = &pkgs[&selected]["pin"];
        let sample = &models["samples"][sc["sample"].as_u64().unwrap() as usize];
        let input_bytes = hex_decode(&st(&sample["input_frame_hex"]));
        let input_ref = mediated.with_host_mut(|h| h.io.stage_model_input(&input_bytes, 4096).expect("stage")).unwrap();
        let mut input = base_input.clone();
        input["input_ref"] = json!(input_ref);
        input["model_ref"] = json!({"model_id": pin["model_id"], "version": pin["version"], "digest": format!("sha256:{}", st(&pin["digest"]))});
        let exec = executor.run_bytes_with_mediated_connectors(
            &cap1, &input, "model.execute",
            MediatedConnectorContext {
                declared_requirements: vec![ConnectorRequirement {
                    connector_id: MODEL_RUNTIME_CONNECTOR.to_string(),
                    version: MODEL_RUNTIME_CONNECTOR_VERSION.to_string(),
                }],
                activated_connectors: vec![mediated.activated()],
            },
        );
        let mut out = match exec {
            Ok(w) => w.value,
            Err(e) => json!({"status":"error","error":{"code":"runtime_error","reason":"runtime_error","message":format!("{e:?}")}}),
        };
        let mut frame: Option<Vec<u8>> = None;
        let ok = out["status"] == json!("ok");
        if ok {
            let oref = st(&out["output_ref"]);
            frame = Some(mediated.with_host_mut(|h| h.io.read_model_output(&oref, 56).expect("read output")).unwrap());
        }
        let evidence = if ok {
            out["model_evidence"].clone()
        } else {
            mediated.with_host_mut(|h| serde_json::to_value(h.model_rights_record(&st(&pin["digest"]))).unwrap()).unwrap()
        };
        let decoded = frame.as_ref().map(|f| decode_logits(f));
        let mut downstream = Value::Null;
        if let Some((digit, score)) = decoded {
            let label = digit.to_string();
            let s2in = json!({
                "evidence": {"id":"digit-request","compatible":true,"score_millis":score,"label":label},
                "candidate": {"label":label,"status":"expected"},
                "policy": spec["read_policy"],
            });
            downstream = match executor.run_bytes(&cap2, &s2in) {
                Ok(o) => json!({"status":"ok","state":o["state"],"output_sha256":sha256_hex(stable_json(&o).as_bytes())}),
                Err(e) => json!({"status":"error","state":null,"output_sha256":null,"message":format!("{e:?}")}),
            };
        }
        if out["error"].is_null() && !ok { out["error"] = json!({}); }
        let err_code = if ok { Value::Null } else if !out["error"]["code"].is_null() { out["error"]["code"].clone() }
            else if !out["reason"].is_null() { out["reason"].clone() } else { json!("error") };
        let err_reason = if ok { Value::Null } else if !out["reason"].is_null() { out["reason"].clone() }
            else if !out["error"]["reason"].is_null() { out["error"]["reason"].clone() } else { err_code.clone() };
        let rec = json!({
            "id": sc["id"], "title": sc["title"], "action": action, "registration": registration,
            "selected": selected, "active_route": current,
            "status": if ok {"ok"} else {"error"},
            "model_version": if ok { evidence["version"].clone() } else { Value::Null },
            "model_digest": if ok { evidence["digest"].clone() } else { Value::Null },
            "package_status": evidence["status"],
            "status_reason": evidence["status_reason"],
            "license_id": if ok { evidence["rights"]["license_id"].clone() } else { Value::Null },
            "tensor_bytes": frame.as_ref().map(|f| f.len()).unwrap_or(0),
            "tensor_sha256": frame.as_ref().map(|f| sha256_hex(f)),
            "tensor_hex": frame.as_ref().map(|f| hex_encode(f)),
            "digit": decoded.map(|d| d.0),
            "score_millis": decoded.map(|d| d.1),
            "error_code": err_code, "error_reason": err_reason,
            "downstream_invocations": if downstream.is_null() {0} else {1},
            "downstream": downstream,
            "ms": t0.elapsed().as_millis() as u64,
        });
        println!("{:20} route={} selected={} {} digit={} err={} reg={}/{} ({}ms)",
            st(&sc["id"]), current, selected, st(&rec["status"]), rec["digit"], rec["error_reason"],
            rec["registration"]["outcome"], rec["registration"]["reason"], rec["ms"]);
        results.push(rec);
    }
    let proof = json!({
        "host_id":"native","host":"Native Rust","sdk":"traverse-runtime@0.17.1","platform":"native",
        "execution_path":"WasmExecutor -> model.execute@1.0.0 -> ExactModelMediatedConnector",
        "host_instances":1,"initial_registration":initial,
        "total_ms":started.elapsed().as_millis() as u64,"scenarios":results,
    });
    fs::write(root.join("proof/native.json"), serde_json::to_string_pretty(&proof).unwrap() + "\n").unwrap();
}
