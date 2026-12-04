//! Native Rust host for the one-lifecycle demo. Uses ONLY the published `traverse-embedder`
//! 0.17.1 crate from crates.io (BundleEmbedder: natively linked traverse-runtime + wasmtime).
//! Runs ../scenario.json in order and writes the same normalized record the web hosts write.
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use traverse_embedder::{BundleEmbedder, EmbedderConfig, EventCallback, SecurityPosture, TraverseEmbedderApi};

fn lower<T: std::fmt::Debug>(v: T) -> String {
    let s = format!("{v:?}");
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if c.is_uppercase() && i > 0 { out.push('_'); }
        out.extend(c.to_lowercase());
    }
    out
}

fn norm_event(e: &Value) -> Value {
    let t = e["event_type"].as_str().unwrap_or("?");
    if t == "state_changed" {
        let d = &e["data"];
        let mut o = json!({ "type": "state_changed", "state": d["state"], "capability_id": d["capability_id"], "instance_id": d["instance_id"] });
        if d.get("input").is_some() { o["input"] = d["input"].clone(); }
        o
    } else {
        let mut o = json!({ "type": t, "code": e["data"]["error"]["code"] });
        if t == "error" { o["message"] = e["data"]["error"]["message"].clone(); }
        o
    }
}

fn main() {
    let root = std::env::args().nth(1).unwrap_or_else(|| "..".into());
    let posture = std::env::var("POSTURE").unwrap_or_else(|_| "production".into());
    let scenario: Value = serde_json::from_str(&std::fs::read_to_string(format!("{root}/scenario.json")).unwrap()).unwrap();
    let mut config = EmbedderConfig::new(format!("{root}/bundle/app.manifest.json"));
    config.security = if posture == "development" { SecurityPosture::Development } else { SecurityPosture::Production };
    let t_all = Instant::now();
    let mut emb = match BundleEmbedder::init(config.clone()) {
        Ok(e) => e,
        Err(err) => {
            eprintln!("init failed: {} {}", err.code.as_str(), err.message);
            let proof = json!({ "host": "native rust (traverse-embedder 0.17.1)", "init_error": { "code": err.code.as_str(), "message": err.message } });
            std::fs::write(format!("{root}/proof/native-rust.json"), serde_json::to_string_pretty(&proof).unwrap()).unwrap();
            std::process::exit(1);
        }
    };
    let events: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&events);
    let cb: EventCallback = Box::new(move |e| sink.lock().unwrap().push(e.clone()));
    emb.subscribe(cb);
    let mut ids: std::collections::HashMap<String, String> = Default::default();
    let mut steps = vec![];
    for s in scenario["steps"].as_array().unwrap() {
        let from = events.lock().unwrap().len();
        let t0 = Instant::now();
        let id = s["id"].as_str().unwrap();
        let op = s["op"].as_str().unwrap();
        let inst: Option<String> = s["instance"].as_str().and_then(|r| ids.get(&r[1..]).cloned());
        let mut r = json!({});
        match op {
            "start" => {
                let o = emb.start_compatible(s["capability"].as_str().unwrap(), s["input_raw"].as_str().unwrap());
                if let Some(i) = &o.instance_id { ids.insert(id.into(), i.clone()); }
                r = json!({ "status": lower(o.status), "code": o.error.as_ref().map(|e| e.code.as_str()), "instance_id": o.instance_id });
            }
            "stop" | "kill" => {
                let cap = s["capability"].as_str().unwrap();
                let o = if op == "stop" { emb.stop_compatible(cap, inst.as_deref()) } else { emb.kill_compatible(cap, inst.as_deref()) };
                r = json!({ "status": lower(o.status), "code": o.error.as_ref().map(|e| e.code.as_str()), "instance_id": inst });
            }
            "submit" => {
                let o = emb.submit(s["target"].as_str().unwrap(), s["input_raw"].as_str().unwrap());
                let evs = events.lock().unwrap()[from..].to_vec();
                let terminal = evs.iter().find(|e| e["event_type"] == "error");
                let code = o.error.as_ref().map(|e| e.code.as_str().to_string())
                    .or_else(|| terminal.and_then(|e| e["data"]["error"]["code"].as_str().map(String::from)));
                r = json!({ "status": lower(o.status), "code": code });
            }
            _ => {}
        }
        let evs: Vec<Value> = events.lock().unwrap()[from..].iter().map(norm_event).collect();
        r["id"] = json!(id); r["op"] = json!(op); r["events"] = json!(evs);
        r["ms"] = json!((t0.elapsed().as_secs_f64() * 10000.0).round() / 10.0);
        println!("{:<26} {} {} {} {}", id, r["status"], r["code"], r["instance_id"], evs.iter().map(|e| e["state"].as_str().or(e["code"].as_str()).unwrap_or(e["type"].as_str().unwrap_or(""))).collect::<Vec<_>>().join(","));
        steps.push(r);
    }
    let raw_types: Vec<Value> = events.lock().unwrap().iter().map(|e| e["event_type"].clone()).collect();
    let proof = json!({
        "host": format!("native rust {} (crates.io traverse-embedder 0.17.1, wasmtime), SecurityPosture::{}", std::env::consts::OS, posture),
        "engine": "native: traverse-runtime + wasmtime linked in-process; lifecycle from traverse-contracts compatible_lifecycle",
        "platform": config.platform, "security_posture": posture,
        "evidence": emb.release_evidence(),
        "wall_ms": t_all.elapsed().as_millis() as u64, "steps": steps, "raw_event_types": raw_types,
    });
    std::fs::write(format!("{root}/proof/{}.json", if posture == "development" { "native-rust-dev" } else { "native-rust" }), serde_json::to_string_pretty(&proof).unwrap() + "\n").unwrap();
}
