//! Native Rust host for "same mistake, same refusal". Uses ONLY the published `traverse-embedder`
//! 0.17.1 crate from crates.io (BundleEmbedder: natively linked traverse-runtime + wasmtime).
//! Runs ../conformance/refusals.json and writes one RAW record per case, the same shape the web
//! and .NET hosts write. POSTURE=production (default) or development. Case op `strict_posture`
//! always uses SecurityPosture::Production (the strictest posture this host offers).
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
fn trim(s: &str) -> String { if s.chars().count() > 300 { s.chars().take(300).collect::<String>() + "..." } else { s.to_string() } }

fn input_text(c: &Value) -> String {
    if let Some(r) = c["input_raw"].as_str() { return r.to_string(); }
    let g = &c["input_gen"];
    let mut o = g["base"].clone();
    o[g["pad_field"].as_str().unwrap()] = json!(g["pad_char"].as_str().unwrap().repeat(g["pad_len"].as_u64().unwrap() as usize));
    o.to_string()
}

struct Host { emb: BundleEmbedder, events: Arc<Mutex<Vec<Value>>> }
fn open(root: &str, bundle: &str, posture: SecurityPosture) -> Result<Host, traverse_embedder::EmbedderError> {
    let mut config = EmbedderConfig::new(format!("{root}/{bundle}/app.manifest.json"));
    config.security = posture;
    let mut emb = BundleEmbedder::init(config)?;
    let events: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&events);
    let cb: EventCallback = Box::new(move |e| sink.lock().unwrap().push(e.clone()));
    emb.subscribe(cb);
    Ok(Host { emb, events })
}
fn submit(h: &mut Host, target: &str, text: &str) -> Value {
    let from = h.events.lock().unwrap().len();
    let o = h.emb.submit(target, text);
    let evs: Vec<Value> = h.events.lock().unwrap()[from..].iter().filter(|e| e["event_type"] != "state_changed").cloned().collect();
    let types: Vec<Value> = evs.iter().map(|e| e["event_type"].clone()).collect();
    let terminal = evs.iter().find(|e| e["event_type"] == "capability_result" || e["event_type"] == "error");
    if let Some(err) = &o.error {
        return json!({ "stage": "submit", "code": err.code.as_str(), "message": trim(&err.message), "output": null, "events": types, "submit_status": lower(o.status) });
    }
    match terminal {
        Some(t) if t["event_type"] == "error" => json!({ "stage": "event", "code": t["data"]["error"]["code"], "message": trim(t["data"]["error"]["message"].as_str().unwrap_or("")), "output": null, "events": types, "submit_status": lower(o.status) }),
        Some(t) => json!({ "stage": "completed", "code": null, "message": null, "output": if t["data"].get("output").is_some() { t["data"]["output"].clone() } else { t["data"].clone() }, "events": types, "submit_status": lower(o.status) }),
        None => json!({ "stage": "no_result", "code": null, "message": null, "output": null, "events": types, "submit_status": lower(o.status) }),
    }
}

fn main() {
    let root = std::env::args().nth(1).unwrap_or_else(|| "..".into());
    let posture_name = std::env::var("POSTURE").unwrap_or_else(|_| "production".into());
    let posture = || if posture_name == "development" { SecurityPosture::Development } else { SecurityPosture::Production };
    let pack: Value = serde_json::from_str(&std::fs::read_to_string(format!("{root}/conformance/refusals.json")).unwrap()).unwrap();
    let t_all = Instant::now();
    let mut shared = match open(&root, "bundle", posture()) {
        Ok(h) => h,
        Err(err) => { eprintln!("init failed: {} {}", err.code.as_str(), err.message); std::process::exit(1); }
    };
    let evidence = shared.emb.release_evidence();
    let mut results = vec![];
    for c in pack["cases"].as_array().unwrap() {
        let id = c["id"].as_str().unwrap(); let target = c["target"].as_str().unwrap();
        let op = c["op"].as_str().unwrap_or("submit");
        let text = input_text(c);
        let t0 = Instant::now();
        let mut r = match op {
            "after_shutdown" => { let mut h = open(&root, "bundle", posture()).unwrap(); h.emb.shutdown(); submit(&mut h, target, &text) }
            "tampered" => match open(&root, "bundle-tampered", posture()) {
                Ok(mut h) => { let mut r = submit(&mut h, target, &text); r["note"] = json!("tampered bundle initialized"); r }
                Err(e) => json!({ "stage": "init", "code": e.code.as_str(), "message": trim(&e.message), "output": null, "events": [] }),
            },
            "strict_posture" => match open(&root, "bundle", SecurityPosture::Production) {
                Ok(mut h) => { let mut r = submit(&mut h, target, &text); r["note"] = json!("SecurityPosture::Production"); r }
                Err(e) => json!({ "stage": "init", "code": e.code.as_str(), "message": trim(&e.message), "output": null, "events": [], "note": "SecurityPosture::Production" }),
            },
            _ => submit(&mut shared, target, &text),
        };
        r["id"] = json!(id); r["target"] = json!(target); r["input_bytes"] = json!(text.len());
        r["ms"] = json!((t0.elapsed().as_secs_f64() * 10000.0).round() / 10.0);
        let out = if r["output"].is_null() { r["message"].as_str().unwrap_or("").chars().take(70).collect::<String>() } else { r["output"].to_string().chars().take(70).collect() };
        println!("{} {:<10} {:<28} {}", id, r["stage"].as_str().unwrap_or(""), r["code"].as_str().unwrap_or(""), out);
        results.push(r);
    }
    shared.emb.shutdown();
    let proof = json!({
        "host": format!("native rust {} (crates.io traverse-embedder 0.17.1, wasmtime), SecurityPosture::{}", std::env::consts::OS, posture_name),
        "engine": "native: traverse-runtime + wasmtime linked in-process",
        "security_posture": posture_name, "evidence": evidence,
        "wall_ms": t_all.elapsed().as_millis() as u64, "results": results,
    });
    std::fs::write(format!("{root}/proof/{}.json", if posture_name == "development" { "native-rust-dev" } else { "native-rust" }), serde_json::to_string_pretty(&proof).unwrap() + "\n").unwrap();
}
