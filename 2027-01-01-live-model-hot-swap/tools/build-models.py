#!/usr/bin/env python3
"""Reproduce the signed hot-swap model packages from pinned Hugging Face ONNX files.

Follows traverse-cli model package-onnx (Traverse v0.17.1): only the memory
section, data count and data section of the audited ONNX runner are rewritten.
Each rebuild signs with a new ephemeral Ed25519 key kept only in memory.
Normal users do not need this script: the signed packages ship with the demo.
Usage: python3 tools/build-models.py --runner runner.wasm --sources sources --resign
"""
import argparse, hashlib, json, os, struct
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization

ROOT = Path(__file__).resolve().parent.parent
RUNNER_SHA = "ac5591fac5f37435667169e969f9117cc6f81dc66b73cd74d1aef9000f5d3a0a"
sha = lambda b: hashlib.sha256(b).hexdigest()

class Reader:
    def __init__(self, b, pos=0):
        self.b, self.pos = b, pos
    def u(self):
        n = shift = 0
        while True:
            x = self.b[self.pos]; self.pos += 1
            n |= (x & 127) << shift; shift += 7
            if not x & 128: return n
    def s(self):
        n = shift = 0
        while True:
            x = self.b[self.pos]; self.pos += 1
            n |= (x & 127) << shift; shift += 7
            if not x & 128:
                if x & 64: n -= 1 << shift
                return n
    def take(self, n):
        v = self.b[self.pos:self.pos+n]; self.pos += n
        if len(v) != n: raise ValueError("truncated wasm")
        return v
    def string(self):
        return self.take(self.u()).decode()

def u(n):
    out = bytearray()
    while True:
        x = n & 127; n >>= 7
        if n: out.append(x | 128)
        else:
            out.append(x); return bytes(out)

def sleb(n):
    out = bytearray()
    while True:
        x = n & 127; n >>= 7
        done = (n == 0 and not x & 64) or (n == -1 and x & 64)
        out.append(x if done else x | 128)
        if done: return bytes(out)

def const(r):
    op = r.take(1)
    if op != b"\x41": raise ValueError(f"unsupported initializer {op.hex()}")
    v = r.s()
    if r.take(1) != b"\x0b": raise ValueError("unsupported initializer end")
    return v

def iexpr(v):
    return b"\x41" + sleb(v) + b"\x0b"

def package_onnx(runner, onnx, tensor):
    if sha(runner) != RUNNER_SHA: raise ValueError("runner is not the audited v0.17.1 ONNX runner")
    r = Reader(runner, 8)
    sections = []
    while r.pos < len(runner):
        start = r.pos
        sid = r.take(1)[0]
        payload = r.take(r.u())
        sections.append((sid, payload, runner[start:r.pos]))
    by_id = {sid: p for sid, p, _ in sections}
    mr = Reader(by_id[5]); assert mr.u() == 1
    flags = mr.u(); initial = mr.u()
    maximum = mr.u() if flags & 1 else None
    if flags not in (0, 1): raise ValueError("unsupported memory")
    gr = Reader(by_id[6]); globals_ = []
    for _ in range(gr.u()):
        typ = gr.take(1); gr.take(1)
        if typ == b"\x7f": globals_.append(const(gr))
        else: raise ValueError("unsupported global")
    er = Reader(by_id[7]); blob_ptr = None
    for _ in range(er.u()):
        name = er.string(); kind = er.take(1)[0]; idx = er.u()
        if name == "TRAVERSE_MODEL_BLOB" and kind == 3: blob_ptr = globals_[idx]
    if blob_ptr is None: raise ValueError("missing TRAVERSE_MODEL_BLOB")
    cfg = json.dumps(tensor, separators=(",", ":")).encode()
    blob = b"TVONNX01" + struct.pack("<II", len(cfg), len(onnx)) + cfg + onnx
    offset = initial * 65536
    pages = initial + (len(blob) + 65535) // 65536
    mem = u(1) + u(flags) + u(pages) + (u(maximum) if maximum is not None else b"")
    dr = Reader(by_id[11]); count = dr.u(); data = bytearray(u(count + 1)); patched = False
    for _ in range(count):
        flag = dr.u()
        if flag == 0:
            start = const(dr); seg = bytearray(dr.take(dr.u()))
            rel = blob_ptr - start
            if 0 <= rel and rel + 8 <= len(seg):
                if seg[rel:rel+8] != b"\xff" * 8: raise ValueError("runner already patched")
                seg[rel:rel+8] = struct.pack("<II", offset, len(blob)); patched = True
            data += u(0) + iexpr(start) + u(len(seg)) + seg
        elif flag == 1:
            seg = dr.take(dr.u()); data += u(1) + u(len(seg)) + seg
        else: raise ValueError(f"unsupported data flag {flag}")
    if not patched: raise ValueError("could not patch runner")
    data += u(0) + iexpr(offset) + u(len(blob)) + blob
    out = bytearray(runner[:8])
    for sid, p, raw in sections:
        new = None
        if sid == 5: new = mem
        elif sid == 11: new = bytes(data)
        elif sid == 12: new = u(Reader(p).u() + 1)
        out += raw if new is None else bytes([sid]) + u(len(new)) + new
    return bytes(out)

def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    b = (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode()
    path.write_bytes(b)
    return b

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runner", required=True)
    ap.add_argument("--sources", default=str(ROOT / "sources"))
    ap.add_argument("--resign", action="store_true", help="rebuild packages and sign with a new ephemeral demo key")
    ap.add_argument("--self-test", nargs=2, metavar=("ONNX", "EXPECTED_WASM"))
    a = ap.parse_args()
    runner = Path(a.runner).read_bytes()
    if a.self_test:
        expected = Path(a.self_test[1]).read_bytes()
        i = expected.rfind(b"TVONNX01")
        c, _ = struct.unpack("<II", expected[i+8:i+16])
        tensor = json.loads(expected[i+16:i+16+c])
        actual = package_onnx(runner, Path(a.self_test[0]).read_bytes(), tensor)
        print("self-test byte-identical:", actual == expected, sha(actual))
        if actual != expected: raise SystemExit(1)
        return
    # Ephemeral demo signing material stays in memory and is discarded on exit.
    if not a.resign: raise SystemExit("pass --resign to rebuild and sign with a new ephemeral demo key")
    key = Ed25519PrivateKey.generate()
    pub = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    key_id = "ed25519:" + sha(pub)
    spec = json.loads((Path(a.sources) / "models.json").read_text())
    packages = {}
    cached = {}
    for name, m in spec["packages"].items():
        onnx = (Path(a.sources) / m["file"]).read_bytes()
        if sha(onnx) != m["sha256"]: raise SystemExit(f"{name}: source digest mismatch")
        cache_key = (m["file"], json.dumps(m["tensor"], sort_keys=True))
        if cache_key not in cached: cached[cache_key] = package_onnx(runner, onnx, m["tensor"])
        wasm = cached[cache_key]
        version = m["version"]
        url = f"https://huggingface.co/{m['repo']}"
        commercial = m.get("commercial_use", "allowed")
        manifest = {
            "schema_version": "2.2.0",
            "model_id": "demo.hf-digits",
            "version": version,
            "wasm_digest": sha(wasm),
            "registry_ref": f"registry:demo.hf-digits@{version}",
            "executable_format": "traverse-model-wasm",
            "abi_version": 3,
            "input_schema_ref": "schema:mnist-28x28-f32",
            "input_schema_version": "1.0.0",
            "output_schema_ref": "schema:mnist-logits-10",
            "output_schema_version": "1.0.0",
            "rights": {
                "license_id": m["license"],
                "attribution": m["attribution"],
                "redistribution": f"Redistribution permitted under {m['license']}; signed with a throwaway demo key (no production trust)",
                "commercial_use": commercial,
                "source_url": url,
                "derivation": {
                    "kind": "converted",
                    "source_digest": sha(onnx),
                    "source_license_id": m["license"],
                    "source_commercial_use": "allowed",
                    "source_url": f"{url}/blob/{m['commit']}/{m['repo_file']}",
                },
            },
            "supported_profiles": ["wasm-cpu"],
            "max_memory_bytes": 33554432,
            "max_fuel": 20000000000,
            "max_input_bytes": 3160,
            "max_output_bytes": 56,
            "max_execution_ms": 10000,
            "offline_allowed": True,
            "max_prepare_fuel": 20000000000,
        }
        d = ROOT / "published" / name
        d.mkdir(parents=True, exist_ok=True)
        mb = write_json(d / "model.manifest.json", manifest)
        write_json(d / "model.sig.json", {"alg": "ed25519", "key_id": key_id, "signature": key.sign(mb).hex()})
        if m.get("reuse_wasm_from"):
            wasm_path = f"published/{m['reuse_wasm_from']}/model.wasm"
        else:
            (d / "model.wasm").write_bytes(wasm)
            wasm_path = f"published/{name}/model.wasm"
        packages[name] = {
            "label": m["label"],
            "source": f"{m['repo']}@{m['commit']}",
            "manifest_path": f"published/{name}/model.manifest.json",
            "signature_path": f"published/{name}/model.sig.json",
            "wasm_path": wasm_path,
            "wasm_sha256": sha(wasm),
            "pin": {
                "model_id": "demo.hf-digits",
                "version": version,
                "digest": sha(mb),
                "offline_allowed": True,
                "target": "wasm-cpu",
                "rights": {"license_id": m["license"], "commercial_use": commercial},
                "key_id": key_id,
            },
        }
    index_path = ROOT / "published" / "models.json"
    old = json.loads(index_path.read_text()) if index_path.exists() else {}
    old.update({"trusted_public_key_hex": pub.hex(), "key_id": key_id, "runner_sha256": RUNNER_SHA, "packages": packages})
    write_json(index_path, old)
    print("wrote", ", ".join(packages), "public key", key_id)

if __name__ == "__main__":
    main()
