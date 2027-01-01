// .NET 8 host for live model hot-swap (Traverse v0.17.1), published NuGet TraverseEmbedder 0.17.1.
// Model inference runs directly on ExactModelHost because .NET BundleEmbedder lacks activateMediatedConnector.
// The downstream classification capability runs as the same catalog WASM over WasmtimeRuntimeBridge.

using System.Buffers.Binary;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Encodings.Web;
using System.Text.Json.Nodes;
using Traverse.Embedder;

var root = Path.GetFullPath(args.Length > 0 ? args[0] : "..");
var spec = JsonNode.Parse(File.ReadAllText(Path.Join(root, "conformance", "scenarios.json")))!;
var models = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "models.json")))!;
var baseInput = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "input.json")))!;

static byte[] Unhex(string h) => Convert.FromHexString(h);
static string Hex(byte[] b) => Convert.ToHexString(b).ToLowerInvariant();
static string Sha256Hex(byte[] b) => Hex(SHA256.HashData(b));
static string Trim(string? s, int n = 260) => s is null ? "" : s.Length > n ? s[..n] + "..." : s;

var stableOpts = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
string StableJson(JsonNode? node)
{
    if (node is null) return "null";
    if (node is JsonArray arr)
        return "[" + string.Join(",", arr.Select(StableJson)) + "]";
    if (node is JsonObject obj)
    {
        var keys = obj.Select(kv => kv.Key).OrderBy(k => k, StringComparer.Ordinal);
        return "{" + string.Join(",", keys.Select(k => JsonSerializer.Serialize(k, stableOpts) + ":" + StableJson(obj[k]))) + "}";
    }
    return node.ToJsonString(stableOpts);
}

static (int label, int scoreMillis) DecodeLogits(byte[] frame)
{
    var logits = new float[10];
    for (int i = 0; i < 10; i++)
        logits[i] = BinaryPrimitives.ReadSingleLittleEndian(frame.AsSpan(16 + i * 4, 4));
    float maxL = logits.Max();
    var exps = logits.Select(x => Math.Exp(x - maxL)).ToArray();
    double sum = exps.Sum();
    int best = 0;
    double bestP = -1;
    for (int i = 0; i < 10; i++)
    {
        double p = exps[i] / sum;
        if (p > bestP) { bestP = p; best = i; }
    }
    return (best, (int)Math.Floor(bestP * 1000.0));
}

// Helper: invoke a stateless catalog capability over WasmtimeRuntimeBridge + runtime.wasm
var bundleRoot = Path.Join(root, "bundle");
var rtBytes = File.ReadAllBytes(Path.Join(bundleRoot, "runtime", "runtime.wasm"));
var rtDigest = "sha256:" + Sha256Hex(rtBytes);

JsonNode InvokeStatelessCapability(string compDirName, string capId, string capVer, JsonNode inputPayload)
{
    var compDir = Path.Join(bundleRoot, "components", compDirName);
    var compMan = JsonNode.Parse(File.ReadAllText(Path.Join(compDir, "component.manifest.json")))!;
    var capWasm = File.ReadAllBytes(Path.Join(compDir, compMan["wasm_binary_path"]!.GetValue<string>()));
    var bridge = new WasmtimeRuntimeBridge(new TraverseBundle(bundleRoot, rtDigest), fuelPerCall: 50_000_000);
    var client = new WasmtimeBridgeClient(bridge);
    var header = Encoding.UTF8.GetBytes(new JsonObject
    {
        ["capability_id"] = capId,
        ["capability_version"] = capVer,
        ["service_type"] = "stateless",
        ["emits"] = new JsonArray(),
        ["host_placement_target"] = "local",
        ["permitted_targets"] = new JsonArray("local"),
    }.ToJsonString());
    var payloadBuf = new byte[4 + header.Length + capWasm.Length];
    BinaryPrimitives.WriteUInt32LittleEndian(payloadBuf, (uint)header.Length);
    header.CopyTo(payloadBuf, 4);
    capWasm.CopyTo(payloadBuf, 4 + header.Length);
    var ready = Encoding.UTF8.GetString(client.Initialize(payloadBuf));
    if (!ready.Contains("ready")) throw new Exception("init failed: " + ready);
    var reqJson = new JsonObject { ["target_id"] = capId, ["input"] = inputPayload.DeepClone() }.ToJsonString();
    client.Submit(Encoding.UTF8.GetBytes(reqJson));
    JsonNode? capOut = null;
    while (client.NextEvent() is { } evBytes)
    {
        var ev = JsonNode.Parse(evBytes)!;
        var evType = ev["type"]?.GetValue<string>() ?? ev["event_type"]?.GetValue<string>();
        if (evType == "capability_result")
            capOut = ev["output"] ?? ev["data"]?["output"];
    }
    return capOut ?? throw new Exception($"No capability_result from {capId}");
}


// One live ExactModelHost across the entire upgrade sequence.
var pkgs = models["packages"]!.AsObject();
var pins = pkgs.Select(kv => ExactModelPin.FromJson(kv.Value!["pin"]!.ToJsonString())).ToArray();
var trustedKey = models["trusted_public_key_hex"]!.GetValue<string>();
using var modelHost = new ExactModelHost(pins, new[] { trustedKey }, "commercial", true, null);
var placementPolicy = new ExactModelPlacementPolicy("policy:default-wasm-cpu", new[] { "wasm-cpu" }, false);

static string S(JsonNode? n) => n!.GetValue<string>();
JsonNode? C(JsonNode? n) => n?.DeepClone();

async Task<JsonObject> Register(string name, string mutation = "")
{
    var p = pkgs[name]!;
    var sw = Stopwatch.StartNew();
    var manifest = File.ReadAllBytes(Path.Join(root, S(p["manifest_path"])));
    var wasm = File.ReadAllBytes(Path.Join(root, S(p["wasm_path"])));
    var sig = File.ReadAllBytes(Path.Join(root, S(p["signature_path"])));
    if (mutation == "tampered_manifest") manifest[^2] ^= 1;
    if (mutation == "tampered_wasm") wasm[^1] ^= 1;
    try
    {
        await modelHost.RegisterPackageAsync(manifest, wasm, sig, placementPolicy, null, CancellationToken.None);
        return new JsonObject { ["package"] = name, ["outcome"] = "accepted", ["code"] = null, ["reason"] = null, ["ms"] = sw.ElapsedMilliseconds };
    }
    catch (ExactModelException ex)
    {
        return new JsonObject { ["package"] = name, ["outcome"] = "rejected", ["code"] = ex.Code ?? "error", ["reason"] = ex.Reason ?? ex.Code ?? "error", ["message"] = Trim(ex.Message), ["ms"] = sw.ElapsedMilliseconds };
    }
    catch (Exception ex)
    {
        return new JsonObject { ["package"] = name, ["outcome"] = "rejected", ["code"] = ex.GetType().Name, ["reason"] = ex.GetType().Name, ["message"] = Trim(ex.Message), ["ms"] = sw.ElapsedMilliseconds };
    }
}

var initial = await Register("v1");
if (S(initial["outcome"]) != "accepted") throw new Exception("v1 registration failed: " + initial.ToJsonString());
var current = "v1";
var results = new JsonArray();

foreach (var sc in spec["scenarios"]!.AsArray())
{
    var sw = Stopwatch.StartNew();
    var action = S(sc!["action"]);
    JsonObject? registration = null;
    if (action == "deprecate" || action == "revoke")
    {
        var status = action == "deprecate" ? "deprecated" : "revoked";
        var reason = action == "deprecate" ? S(spec["deprecation"]!["reason"]) : S(spec["revocation"]!["reason"]);
        modelHost.SetPackageStatus(new Dictionary<string, PackageStatusEntry>
        {
            [S(pkgs["v1"]!["pin"]!["digest"])] = new PackageStatusEntry(status, reason),
        });
    }
    else if (sc["candidate"] is JsonNode candidateNode)
    {
        var candidate = S(candidateNode);
        registration = await Register(candidate, action);
        if (S(registration["outcome"]) == "accepted" && action != "reregister_revoked")
        {
            var target = spec["deprecation"]!["replacement"]!;
            var cp = pkgs[candidate]!["pin"]!;
            if (S(target["model_id"]) == S(cp["model_id"]) && S(target["version"]) == S(cp["version"]) && S(target["digest"]) == S(cp["digest"]))
                current = S(spec["deprecation"]!["replacement_package"]);
        }
    }

    var route = S(sc["route"]);
    var selected = route == "current" ? current : route;
    var pin = pkgs[selected]!["pin"]!;
    var sample = models["samples"]![sc["sample"]!.GetValue<int>()]!;
    var inputRef = modelHost.StageModelInput(Unhex(S(sample["input_frame_hex"])), 4096);
    var payload = baseInput.DeepClone().AsObject();
    payload["input_ref"] = inputRef;
    payload["model_ref"] = new JsonObject
    {
        ["model_id"] = S(pin["model_id"]),
        ["version"] = S(pin["version"]),
        ["digest"] = "sha256:" + S(pin["digest"]),
    };

    byte[]? frame = null;
    JsonNode? evidence = null;
    string? errCode = null, errReason = null;
    try
    {
        var exec = await modelHost.ExecuteAsync(payload, new[] { "public" }, CancellationToken.None);
        frame = modelHost.ReadModelOutput(exec.OutputRef, 56);
        evidence = exec.ModelEvidence is not null ? ExactModelHost.RecordJson(exec.ModelEvidence) : null;
    }
    catch (ExactModelException ex)
    {
        errCode = ex.Code ?? "error";
        errReason = ex.Reason ?? ex.Code ?? "error";
    }
    catch (Exception ex)
    {
        errCode = ex.GetType().Name;
        errReason = ex.GetType().Name;
        Console.Error.WriteLine(ex);
    }
    bool ok = frame is not null;
    if (!ok)
    {
        var record = modelHost.ModelRightsRecord(S(pin["digest"]));
        evidence = record is not null ? ExactModelHost.RecordJson(record) : null;
    }
    int? digit = null, score = null;
    JsonObject? downstream = null;
    if (frame is not null)
    {
        var (lbl, sm) = DecodeLogits(frame);
        digit = lbl; score = sm;
        var label = lbl.ToString();
        var s2in = new JsonObject
        {
            ["evidence"] = new JsonObject { ["id"] = "digit-request", ["compatible"] = true, ["score_millis"] = sm, ["label"] = label },
            ["candidate"] = new JsonObject { ["label"] = label, ["status"] = "expected" },
            ["policy"] = C(spec["read_policy"]),
        };
        try
        {
            var o = InvokeStatelessCapability("classification.outcome-resolve", "classification.outcome-resolve", "1.1.0", s2in);
            downstream = new JsonObject { ["status"] = "ok", ["state"] = C(o["state"]), ["output_sha256"] = Sha256Hex(Encoding.UTF8.GetBytes(StableJson(o))) };
        }
        catch (Exception ex)
        {
            downstream = new JsonObject { ["status"] = "error", ["state"] = null, ["output_sha256"] = null, ["message"] = Trim(ex.Message) };
        }
    }

    var rec = new JsonObject
    {
        ["id"] = C(sc["id"]), ["title"] = C(sc["title"]), ["action"] = action, ["registration"] = registration,
        ["selected"] = selected, ["active_route"] = current,
        ["status"] = ok ? "ok" : "error",
        ["model_version"] = ok ? C(evidence?["version"]) : null,
        ["model_digest"] = ok ? C(evidence?["digest"]) : null,
        ["package_status"] = C(evidence?["status"]),
        ["status_reason"] = C(evidence?["status_reason"]),
        ["license_id"] = ok ? C(evidence?["rights"]?["license_id"]) : null,
        ["tensor_bytes"] = frame?.Length ?? 0,
        ["tensor_sha256"] = frame is not null ? Sha256Hex(frame) : null,
        ["tensor_hex"] = frame is not null ? Hex(frame) : null,
        ["digit"] = digit, ["score_millis"] = score,
        ["error_code"] = errCode, ["error_reason"] = errReason,
        ["downstream_invocations"] = downstream is null ? 0 : 1,
        ["downstream"] = downstream,
        ["ms"] = sw.ElapsedMilliseconds,
    };
    Console.WriteLine($"{S(sc["id"]),-20} route={current} selected={selected} {(ok ? "ok" : "error")} digit={digit} err={errReason ?? "-"} reg={registration?["outcome"]}/{registration?["reason"]} ({sw.ElapsedMilliseconds}ms)");
    results.Add(rec);
}

var proof = new JsonObject
{
    ["host_id"] = "dotnet", ["host"] = ".NET 8", ["sdk"] = "TraverseEmbedder@0.17.1", ["platform"] = "native",
    ["execution_path"] = "ExactModelHost direct (no model.execute WASM); downstream via WasmtimeRuntimeBridge",
    ["host_instances"] = 1, ["initial_registration"] = initial,
    ["generated_at"] = DateTime.UtcNow.ToString("o"),
    ["scenarios"] = results,
};
File.WriteAllText(Path.Join(root, "proof", "dotnet.json"),
    proof.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) + "\n");
