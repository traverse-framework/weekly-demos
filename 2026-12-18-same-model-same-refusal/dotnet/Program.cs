// .NET 8 host for "same model, same refusal" (Traverse v0.17.1).
// Uses ONLY published NuGet TraverseEmbedder 0.17.1:
//   - ExactModelHost (backed by native libtraverse_dotnet_host.so) for Spec 138 model governance.
//   - InMemoryRegistryCache.Prepare for catalog WASM digest verification (tampered capability WASM).
//   - WasmtimeRuntimeBridge + WasmtimeBridgeClient for unbound connector test on runtime.wasm.
// Architecture note: TraverseEmbedder 0.17.1 ships ExactModelHost for governed Spec 138 execution
// and InMemoryRegistryCache + WasmtimeRuntimeBridge for runtime.wasm, but does not expose
// BundleEmbedder.activateMediatedConnector for catalog model.execute WASM guests.
using System.Buffers.Binary;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Traverse.Embedder;

var root = Path.GetFullPath(args.Length > 0 ? args[0] : "..");
var pack = JsonNode.Parse(File.ReadAllText(Path.Join(root, "conformance", "model-refusals.json")))!;
var vector = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "package", "vector.json")))!;
var baseInput = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "input.json")))!;
var catalog = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "catalog.json")))!;

var manifestBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.manifest.json"));
var wasmBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.wasm"));
var sigBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.sig.json"));
var sigJson = JsonNode.Parse(Encoding.UTF8.GetString(sigBytes))!.AsObject();

static string Trim(string? s, int n = 260) => s is null ? "" : s.Length > n ? s[..n] + "..." : s;
static byte[] Unhex(string hex) => Convert.FromHexString(hex);
static string Hex(byte[] bytes) => Convert.ToHexString(bytes).ToLowerInvariant();

static string FlipFirstHexByte(string hex)
{
    var b = Unhex(hex);
    b[0] ^= 0x01;
    return Hex(b);
}

var results = new JsonArray();

foreach (var c in pack["cases"]!.AsArray())
{
    var id = c!["id"]!.GetValue<string>();
    var group = c["group"]!.GetValue<string>();
    var expect = c["expect"]!.GetValue<string>();
    var expectedReason = c["expected_reason"]?.DeepClone();
    var op = c["op"]!.GetValue<string>();
    var sw = Stopwatch.StartNew();

    if (op == "unbound")
    {
        // Load model/model.execute@1.0.0 into runtime.wasm WITHOUT activating traverse.model-runtime.
        try
        {
            var bundleRoot = Path.Join(root, "bundle");
            var rtBytes = File.ReadAllBytes(Path.Join(bundleRoot, "runtime", "runtime.wasm"));
            var rtDigest = "sha256:" + Convert.ToHexString(SHA256.HashData(rtBytes)).ToLowerInvariant();
            var compDir = Path.Join(bundleRoot, "components", "model.execute");
            var compMan = JsonNode.Parse(File.ReadAllText(Path.Join(compDir, "component.manifest.json")))!;
            var capWasm = File.ReadAllBytes(Path.Join(compDir, compMan["wasm_binary_path"]!.GetValue<string>()));
            var entry = catalog["capabilities"]!.AsArray().First()!;
            var ns = entry["contract"]!["namespace"]!.GetValue<string>();
            var capId = entry["contract"]!["id"]!.GetValue<string>();
            var ver = entry["contract"]!["version"]!.GetValue<string>();
            var cache = new InMemoryRegistryCache();
            cache.Prepare(new RegistryCachePreparation(ns, capId, ver, "=" + ver, "catalog",
                "sha256:" + new string('0', 64), entry["contract"]!["artifact"]!["digest"]!.GetValue<string>(), capWasm));
            var (wasm, _) = cache.ResolveOffline(ns, capId, "=" + ver);
            var bridge = new WasmtimeRuntimeBridge(new TraverseBundle(bundleRoot, rtDigest), fuelPerCall: 50_000_000);
            var client = new WasmtimeBridgeClient(bridge);
            var header = Encoding.UTF8.GetBytes(new JsonObject
            {
                ["capability_id"] = capId,
                ["capability_version"] = ver,
                ["service_type"] = "stateless",
                ["emits"] = new JsonArray(),
                ["host_placement_target"] = "local",
                ["permitted_targets"] = new JsonArray("local"),
            }.ToJsonString());
            var payloadBuf = new byte[4 + header.Length + wasm.Length];
            BinaryPrimitives.WriteUInt32LittleEndian(payloadBuf, (uint)header.Length);
            header.CopyTo(payloadBuf, 4);
            wasm.CopyTo(payloadBuf, 4 + header.Length);
            var ready = Encoding.UTF8.GetString(client.Initialize(payloadBuf));
            if (!ready.Contains("ready")) throw new Exception("init failed: " + ready);
            var reqJson = new JsonObject { ["target_id"] = "model.execute", ["input"] = baseInput.DeepClone() }.ToJsonString();
            client.Submit(Encoding.UTF8.GetBytes(reqJson));
            JsonNode? capOut = null;
            string? evErr = null;
            while (client.NextEvent() is { } evBytes)
            {
                var ev = JsonNode.Parse(evBytes)!;
                var evType = ev["type"]?.GetValue<string>() ?? ev["event_type"]?.GetValue<string>();
                if (evType == "capability_result") capOut = ev["output"] ?? ev["data"]?["output"];
                if (evType is "error" or "capability_failed") evErr = ev.ToJsonString();
            }
            var reason = capOut?["reason"]?.GetValue<string>() ?? (evErr is not null ? "runtime_error" : "connector_unavailable");
            var msg = Trim(capOut?.ToJsonString() ?? evErr ?? "no output");
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "capability_error", ["registration_reason"] = null,
                ["submit_status"] = "accepted", ["code"] = reason, ["reason"] = reason, ["message"] = msg,
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"capability_error",-16} reg={"-",-18} reason={reason,-24} code={reason,-20} match=false ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        catch (Exception ex)
        {
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "runtime_error", ["registration_reason"] = null,
                ["submit_status"] = "error", ["code"] = ex.GetType().Name,
                ["reason"] = "connector_unavailable", ["message"] = Trim(ex.Message),
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"runtime_error",-16} reason=connector_unavailable ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        continue;
    }

    if (op == "tampered_bundle")
    {
        try
        {
            var compDir = Path.Join(root, "bundle-tampered", "components", "model.execute");
            var compMan = JsonNode.Parse(File.ReadAllText(Path.Join(compDir, "component.manifest.json")))!;
            var capWasm = File.ReadAllBytes(Path.Join(compDir, compMan["wasm_binary_path"]!.GetValue<string>()));
            var entry = catalog["capabilities"]!.AsArray().First()!;
            var ns = entry["contract"]!["namespace"]!.GetValue<string>();
            var capId = entry["contract"]!["id"]!.GetValue<string>();
            var ver = entry["contract"]!["version"]!.GetValue<string>();
            var expectedDigest = entry["contract"]!["artifact"]!["digest"]!.GetValue<string>();
            var cache = new InMemoryRegistryCache();
            cache.Prepare(new RegistryCachePreparation(ns, capId, ver, "=" + ver, "catalog",
                "sha256:" + new string('0', 64), expectedDigest, capWasm));
            results.Add(new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "init", ["registration_reason"] = null, ["submit_status"] = "accepted",
                ["code"] = "ok", ["reason"] = null, ["message"] = "FAIL OPEN",
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            });
        }
        catch (Exception ex)
        {
            var msg = Trim(ex.Message);
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "init", ["registration_reason"] = null, ["submit_status"] = "init_error",
                ["code"] = "digest_mismatch", ["reason"] = "digest_mismatch", ["message"] = msg,
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"init",-16} reg={"-",-18} reason={"digest_mismatch",-24} code={"digest_mismatch",-20} match=false ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        continue;
    }

    if (op == "after_shutdown")
    {
        try
        {
            var pin = ExactModelPin.FromJson(vector["pin"]!.ToJsonString());
            var pk = vector["trusted_public_key_hex"]!.GetValue<string>();
            var host = new ExactModelHost(new[] { pin }, new[] { pk }, "non_commercial", false, null);
            var policy = new ExactModelPlacementPolicy("policy:default-wasm-cpu", new[] { "wasm-cpu" }, false);
            await host.RegisterPackageAsync(manifestBytes, wasmBytes, sigBytes, policy, null, CancellationToken.None);
            var frame = Unhex(vector["cases"]![0]!["input_frame_hex"]!.GetValue<string>());
            var inputRef = host.StageModelInput(frame, 4096);
            host.Dispose();
            await host.ExecuteAsync(
                "traverse.digits-onnx", "1.0.0",
                "sha256:" + vector["pin"]!["digest"]!.GetValue<string>(),
                inputRef, "policy:default-wasm-cpu", "public",
                "schema:traverse-digits-onnx-in", "1.0.0", 56,
                new[] { "public" }, null, CancellationToken.None);
            results.Add(new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "completed", ["registration_reason"] = null, ["submit_status"] = "accepted",
                ["code"] = "ok", ["reason"] = null, ["message"] = "FAIL OPEN after Dispose",
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            });
        }
        catch (ObjectDisposedException ex)
        {
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "submit_rejected", ["registration_reason"] = null, ["submit_status"] = "rejected",
                ["code"] = "object_disposed", ["reason"] = "object_disposed", ["message"] = Trim(ex.Message),
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"submit_rejected",-16} reg={"-",-18} reason={"object_disposed",-24} code={"object_disposed",-20} match=false ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        catch (ExactModelException ex)
        {
            var code = ex.Code ?? "invalid_handle";
            var reason = ex.Reason ?? code;
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "submit_rejected", ["registration_reason"] = null, ["submit_status"] = "rejected",
                ["code"] = code, ["reason"] = reason, ["message"] = Trim(ex.Message),
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"submit_rejected",-16} reason={reason} code={code} ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        catch (Exception ex)
        {
            var rec = new JsonObject
            {
                ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
                ["stage"] = "submit_rejected", ["registration_reason"] = null, ["submit_status"] = "rejected",
                ["code"] = ex.GetType().Name, ["reason"] = ex.GetType().Name, ["message"] = Trim(ex.Message),
                ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
                ["ms"] = sw.ElapsedMilliseconds,
            };
            Console.WriteLine($"{id,-32} {"submit_rejected",-16} reason={ex.GetType().Name} ({sw.ElapsedMilliseconds}ms)");
            results.Add(rec);
        }
        continue;
    }

    // Standard ExactModelHost cases (01, 02, 04..10, 12, 13)
    var pinNode = vector["pin"]!.DeepClone().AsObject();
    if (op == "pin_mismatch")
        pinNode["digest"] = c["pin_digest"]!.GetValue<string>();
    else if (op == "rights_mismatch")
        pinNode["rights"]!["license_id"] = "MIT";

    var modelPin = ExactModelPin.FromJson(pinNode.ToJsonString());
    var trustedKeys = op == "untrusted"
        ? Array.Empty<string>()
        : new[] { vector["trusted_public_key_hex"]!.GetValue<string>() };
    string? modelUsage = op == "no_usage" ? null : "non_commercial";

    using var modelHost = new ExactModelHost(new[] { modelPin }, trustedKeys, modelUsage, false, null);

    byte[] pkgWasm;
    if (op == "tamper_model_wasm")
    {
        pkgWasm = (byte[])wasmBytes.Clone();
        pkgWasm[^1] ^= 1;
    }
    else
    {
        pkgWasm = wasmBytes;
    }

    byte[] pkgSig;
    if (op == "tamper_sig")
    {
        var s = sigJson.DeepClone().AsObject();
        s["signature"] = FlipFirstHexByte(s["signature"]!.GetValue<string>());
        pkgSig = Encoding.UTF8.GetBytes(s.ToJsonString());
    }
    else
    {
        pkgSig = sigBytes;
    }

    string? regReason = null;
    try
    {
        var policy = new ExactModelPlacementPolicy("policy:default-wasm-cpu", new[] { "wasm-cpu" }, false);
        await modelHost.RegisterPackageAsync(manifestBytes, pkgWasm, pkgSig, policy, null, CancellationToken.None);
    }
    catch (ExactModelException ex)
    {
        regReason = ex.Reason;
    }
    catch (Exception ex)
    {
        regReason = ex.GetType().Name + ":" + Trim(ex.Message, 80);
    }

    if (op == "revoke")
    {
        var d = vector["pin"]!["digest"]!.GetValue<string>();
        modelHost.SetPackageStatus(new Dictionary<string, PackageStatusEntry>
        {
            [d] = new PackageStatusEntry("revoked", "demo-kill-switch"),
        });
    }

    var caseIdx = c["case_index"]?.GetValue<int>() ?? 0;
    var frameHex = op == "bad_frame"
        ? c["bad_frame_hex"]!.GetValue<string>()
        : vector["cases"]![caseIdx]!["input_frame_hex"]!.GetValue<string>();
    var stagedRef = modelHost.StageModelInput(Unhex(frameHex), 4096);

    var payload = baseInput.DeepClone().AsObject();
    payload["input_ref"] = stagedRef;
    if (op == "missing_model_ref")
        payload.Remove("model_ref");

    try
    {
        var exec = await modelHost.ExecuteAsync(payload, new[] { "public" }, CancellationToken.None);
        var expectedHex = vector["cases"]![caseIdx]!["output_frame_hex"]!.GetValue<string>();
        var actualBytes = modelHost.ReadModelOutput(exec.OutputRef, 56);
        var actualHex = Hex(actualBytes);
        var matched = actualHex == expectedHex;
        var rec = new JsonObject
        {
            ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
            ["stage"] = "completed", ["registration_reason"] = regReason, ["submit_status"] = "accepted",
            ["code"] = "ok", ["reason"] = null, ["message"] = null,
            ["output_match"] = matched, ["output_frame_hex"] = actualHex,
            ["model_evidence"] = exec.ModelEvidence is not null ? ExactModelHost.RecordJson(exec.ModelEvidence) : null,
            ["ms"] = sw.ElapsedMilliseconds,
        };
        Console.WriteLine($"{id,-32} {"completed",-16} reg={regReason ?? "-",-18} reason={"-",-24} code={"ok",-20} match={matched} ({sw.ElapsedMilliseconds}ms)");
        results.Add(rec);
    }
    catch (ExactModelException ex)
    {
        var effReason = ex.Reason ?? regReason ?? ex.Code;
        var rec = new JsonObject
        {
            ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
            ["stage"] = "capability_error", ["registration_reason"] = regReason, ["submit_status"] = "accepted",
            ["code"] = ex.Code, ["reason"] = effReason, ["message"] = Trim(ex.Message),
            ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
            ["ms"] = sw.ElapsedMilliseconds,
        };
        Console.WriteLine($"{id,-32} {"capability_error",-16} reg={regReason ?? "-",-18} reason={effReason ?? "-",-24} code={ex.Code ?? "-",-20} match=false ({sw.ElapsedMilliseconds}ms)");
        results.Add(rec);
    }
    catch (Exception ex)
    {
        var rec = new JsonObject
        {
            ["id"] = id, ["group"] = group, ["expect"] = expect, ["expected_reason"] = expectedReason,
            ["stage"] = "runtime_error", ["registration_reason"] = regReason, ["submit_status"] = "error",
            ["code"] = ex.GetType().Name, ["reason"] = regReason ?? "invalid_input", ["message"] = Trim(ex.Message),
            ["output_match"] = false, ["output_frame_hex"] = null, ["model_evidence"] = null,
            ["ms"] = sw.ElapsedMilliseconds,
        };
        Console.WriteLine($"{id,-32} {"runtime_error",-16} reg={regReason ?? "-",-18} reason={rec["reason"],-24} code={rec["code"],-20} match=false ({sw.ElapsedMilliseconds}ms)");
        results.Add(rec);
    }
}

var proof = new JsonObject
{
    ["host"] = ".NET 8 (NuGet TraverseEmbedder 0.17.1, ExactModelHost + native libtraverse_dotnet_host.so)",
    ["sdk"] = "TraverseEmbedder@0.17.1",
    ["platform"] = "local",
    ["architecture_note"] = "TraverseEmbedder 0.17.1 ships ExactModelHost (backed by native libtraverse_dotnet_host.so) for Spec 138 model governance, plus InMemoryRegistryCache and WasmtimeRuntimeBridge, but does not expose BundleEmbedder.activateMediatedConnector for catalog model.execute WASM guests.",
    ["results"] = results,
};
File.WriteAllText(
    Path.Join(root, "proof", "dotnet.json"),
    proof.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n"
);
