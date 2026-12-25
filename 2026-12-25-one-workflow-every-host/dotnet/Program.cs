// .NET 8 host for "One workflow, every host" (Traverse v0.17.1).
// Uses ONLY published NuGet TraverseEmbedder 0.17.1:
//   - Step 1: ExactModelHost (backed by native libtraverse_dotnet_host.so) for Spec 138 governance + ONNX inference.
//   - Steps 2-4: WasmtimeRuntimeBridge + WasmtimeBridgeClient + InMemoryRegistryCache running the exact same
//     catalog WASM capabilities over runtime.wasm.
// Honest gap note: TraverseEmbedder 0.17.1 does not yet expose BundleEmbedder.activateMediatedConnector
// for model.execute WASM guests, so Step 1 executes directly on ExactModelHost while Steps 2-4 run through
// WasmtimeRuntimeBridge.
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
var vector = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "package", "vector.json")))!;
var baseInput = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "input.json")))!;
var catalog = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "catalog.json")))!;

var manifestBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.manifest.json"));
var wasmBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.wasm"));
var sigBytes = File.ReadAllBytes(Path.Join(root, "published", "package", "model.sig.json"));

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

// One live ExactModelHost across all 4 scenarios (live active -> deprecated -> revoked flips)
var modelPin = ExactModelPin.FromJson(vector["pin"]!.ToJsonString());
var trustedKey = vector["trusted_public_key_hex"]!.GetValue<string>();
var pinDigest = vector["pin"]!["digest"]!.GetValue<string>();
using var modelHost = new ExactModelHost(new[] { modelPin }, new[] { trustedKey }, "non_commercial", false, null);
var placementPolicy = new ExactModelPlacementPolicy("policy:default-wasm-cpu", new[] { "wasm-cpu" }, false);
await modelHost.RegisterPackageAsync(manifestBytes, wasmBytes, sigBytes, placementPolicy, null, CancellationToken.None);

var policyLimit = spec["policy_limit_cad"]!.GetValue<long>();
var results = new JsonArray();

foreach (var sc in spec["scenarios"]!.AsArray())
{
    var swSc = Stopwatch.StartNew();
    var scId = sc!["id"]!.GetValue<string>();
    var title = sc["title"]!.GetValue<string>();
    var pkgStatus = sc["package_status"]!.GetValue<string>();
    var statusReason = sc["status_reason"]?.GetValue<string>() ?? "";
    var caseIdx = sc["case_index"]!.GetValue<int>();
    var chequeId = sc["cheque_id"]!.GetValue<string>();
    var payee = sc["payee"]!.GetValue<string>();
    var multiplier = sc["multiplier"]!.GetValue<long>();
    var expectedOutcome = sc["expected_outcome"]!.GetValue<string>();

    if (pkgStatus == "active")
    {
        modelHost.SetPackageStatus(new Dictionary<string, PackageStatusEntry>());
    }
    else
    {
        modelHost.SetPackageStatus(new Dictionary<string, PackageStatusEntry>
        {
            [pinDigest] = new PackageStatusEntry(pkgStatus, statusReason),
        });
    }

    var vecCase = vector["cases"]![caseIdx]!;
    var inBytes = Unhex(vecCase["input_frame_hex"]!.GetValue<string>());
    var expectedOutHex = vecCase["output_frame_hex"]!.GetValue<string>();
    var inputRef = modelHost.StageModelInput(inBytes, 4096);

    var payload = baseInput.DeepClone().AsObject();
    payload["input_ref"] = inputRef;

    var sw1 = Stopwatch.StartNew();
    bool s1Ok = false;
    string? outHex = null;
    string? tensorSha = null;
    bool tensorMatch = false;
    int? decodedDigit = null;
    int? scoreMillis = null;
    JsonNode? modelEvidence = null;
    string? errCode = null;
    string? errReason = null;
    string? errMsg = null;

    try
    {
        var exec = await modelHost.ExecuteAsync(payload, new[] { "public" }, CancellationToken.None);
        var actualBytes = modelHost.ReadModelOutput(exec.OutputRef, 56);
        outHex = Hex(actualBytes);
        tensorSha = Sha256Hex(actualBytes);
        tensorMatch = outHex == expectedOutHex;
        var (lbl, sm) = DecodeLogits(actualBytes);
        decodedDigit = lbl;
        scoreMillis = sm;
        modelEvidence = exec.ModelEvidence is not null ? ExactModelHost.RecordJson(exec.ModelEvidence) : null;
        s1Ok = true;
    }
    catch (ExactModelException ex)
    {
        errCode = ex.Code ?? "error";
        errReason = ex.Reason ?? ex.Code ?? "error";
        errMsg = Trim(ex.Message);
    }
    catch (Exception ex)
    {
        errCode = ex.GetType().Name;
        errReason = ex.GetType().Name;
        errMsg = Trim(ex.Message);
    }
    sw1.Stop();

    var obsStatus = modelEvidence?["status"]?.GetValue<string>() ?? pkgStatus;
    var depWarn = obsStatus == "deprecated"
        ? (modelEvidence?["status_reason"]?.GetValue<string>() ?? statusReason)
        : null;

    var step1 = new JsonObject
    {
        ["step"] = 1,
        ["capability"] = spec["capabilities"]!["step1"]!.GetValue<string>(),
        ["executed"] = true,
        ["status"] = s1Ok ? "ok" : "error",
        ["ms"] = sw1.ElapsedMilliseconds,
        ["tensor_bytes"] = outHex is not null ? outHex.Length / 2 : 0,
        ["tensor_sha256"] = tensorSha,
        ["tensor_matches_signed_vector"] = tensorMatch,
        ["decoded_digit"] = decodedDigit,
        ["score_millis"] = scoreMillis,
        ["model_evidence"] = modelEvidence?.DeepClone(),
        ["package_status"] = obsStatus,
        ["deprecation_warning"] = depWarn,
        ["error_code"] = errCode,
        ["error_reason"] = errReason,
        ["error_message"] = errMsg,
    };

    var step2 = new JsonObject { ["step"] = 2, ["capability"] = spec["capabilities"]!["step2"]!.GetValue<string>(), ["executed"] = false, ["status"] = "skipped", ["ms"] = 0 };
    var step3 = new JsonObject { ["step"] = 3, ["capability"] = spec["capabilities"]!["step3"]!.GetValue<string>(), ["executed"] = false, ["status"] = "skipped", ["ms"] = 0 };
    var step4 = new JsonObject { ["step"] = 4, ["capability"] = spec["capabilities"]!["step4"]!.GetValue<string>(), ["executed"] = false, ["status"] = "skipped", ["ms"] = 0 };

    long? amountCad = null;
    bool authorized = false;
    string? formattedAmount = null;
    string finalOutcome = "killed_at_step1";

    if (s1Ok && decodedDigit is int digit && scoreMillis is int smVal)
    {
        // Step 2: classification.outcome-resolve@1.1.0
        var sw2 = Stopwatch.StartNew();
        var s2In = new JsonObject
        {
            ["evidence"] = new JsonObject
            {
                ["id"] = $"{chequeId}-d1",
                ["compatible"] = true,
                ["score_millis"] = smVal,
                ["label"] = digit.ToString(),
            },
            ["candidate"] = new JsonObject { ["label"] = digit.ToString(), ["status"] = "expected" },
            ["policy"] = spec["read_policy"]!.DeepClone(),
        };
        var s2Out = InvokeStatelessCapability("classification.outcome-resolve", "classification.outcome-resolve", "1.1.0", s2In);
        sw2.Stop();
        var state = s2Out["state"]?.GetValue<string>() ?? "unknown";
        step2 = new JsonObject
        {
            ["step"] = 2,
            ["capability"] = spec["capabilities"]!["step2"]!.GetValue<string>(),
            ["executed"] = true,
            ["status"] = "ok",
            ["ms"] = sw2.ElapsedMilliseconds,
            ["state"] = state,
            ["reason"] = s2Out["reason"]?.DeepClone(),
            ["output_sha256"] = Sha256Hex(Encoding.UTF8.GetBytes(StableJson(s2Out))),
        };

        // Step 3: core.authorize@1.2.0
        var amt = digit * multiplier;
        amountCad = amt;
        var resourceType = state != "provisional"
            ? "cheque.unknown"
            : amt > policyLimit
                ? "cheque.over_limit"
                : "cheque.within_limit";
        var sw3 = Stopwatch.StartNew();
        var s3In = new JsonObject
        {
            ["principal"] = spec["principal"]!.DeepClone(),
            ["action"] = "cheque.deposit",
            ["resource"] = new JsonObject
            {
                ["type"] = resourceType,
                ["id"] = chequeId,
                ["attributes"] = new JsonObject
                {
                    ["tenant_id"] = spec["tenant"]!.GetValue<string>(),
                    ["amount_cad"] = amt,
                    ["payee"] = payee,
                    ["model_status"] = obsStatus,
                },
            },
            ["context"] = new JsonObject { ["channel"] = "mobile-app" },
            ["policy"] = spec["deposit_policy"]!.DeepClone(),
        };
        var s3Out = InvokeStatelessCapability("core.authorize", "core.authorize", "1.2.0", s3In);
        sw3.Stop();
        var decision = s3Out["decision"]?.GetValue<string>() ?? "deny";
        authorized = decision == "allow";
        var matchedRule = s3Out["matched_rules"]?[0]?["rule_id"]?.GetValue<string>() ?? s3Out["reason_code"]?.GetValue<string>();
        step3 = new JsonObject
        {
            ["step"] = 3,
            ["capability"] = spec["capabilities"]!["step3"]!.GetValue<string>(),
            ["executed"] = true,
            ["status"] = "ok",
            ["ms"] = sw3.ElapsedMilliseconds,
            ["resource_type"] = resourceType,
            ["decision"] = decision,
            ["matched_rule"] = matchedRule,
            ["obligations"] = s3Out["obligations"]?.DeepClone() ?? new JsonArray(),
            ["output_sha256"] = Sha256Hex(Encoding.UTF8.GetBytes(StableJson(s3Out))),
        };

        if (authorized)
        {
            var sw4 = Stopwatch.StartNew();
            var s4In = new JsonObject
            {
                ["amount"] = amt,
                ["currency_code"] = spec["currency_code"]!.GetValue<string>(),
                ["locale"] = spec["locale"]!.GetValue<string>(),
            };
            var s4Out = InvokeStatelessCapability("formatting.format-currency", "formatting.format-currency", "1.2.0", s4In);
            sw4.Stop();
            formattedAmount = s4Out["formatted"]?.GetValue<string>();
            step4 = new JsonObject
            {
                ["step"] = 4,
                ["capability"] = spec["capabilities"]!["step4"]!.GetValue<string>(),
                ["executed"] = true,
                ["status"] = "ok",
                ["ms"] = sw4.ElapsedMilliseconds,
                ["formatted"] = formattedAmount,
                ["output_sha256"] = Sha256Hex(Encoding.UTF8.GetBytes(StableJson(s4Out))),
            };
            finalOutcome = obsStatus == "deprecated" ? "approved_with_deprecation" : "approved";
        }
        else
        {
            finalOutcome = "policy_denied";
        }
    }

    var steps = new JsonArray { step1, step2, step3, step4 };
    int execCount = steps.Count(s => s!["executed"]!.GetValue<bool>());
    int downstream = steps.Skip(1).Count(s => s!["executed"]!.GetValue<bool>());
    swSc.Stop();

    Console.WriteLine(
        $"{scId,-22} outcome={finalOutcome,-26} steps={execCount}/4 downstream={downstream} pkg_status={obsStatus,-10} tensor={(tensorSha ?? "-")[..Math.Min(12, (tensorSha ?? "-").Length)]} err={errReason ?? "-"} fmt={formattedAmount ?? "-"} ({swSc.ElapsedMilliseconds}ms)"
    );

    results.Add(new JsonObject
    {
        ["id"] = scId,
        ["title"] = title,
        ["requested_package_status"] = pkgStatus,
        ["cheque_id"] = chequeId,
        ["payee"] = payee,
        ["amount_cad"] = amountCad,
        ["authorized"] = authorized,
        ["formatted_amount"] = formattedAmount,
        ["outcome"] = finalOutcome,
        ["expected_outcome"] = expectedOutcome,
        ["passed"] = finalOutcome == expectedOutcome,
        ["steps_executed"] = execCount,
        ["downstream_invocations"] = downstream,
        ["ms"] = swSc.ElapsedMilliseconds,
        ["steps"] = steps,
    });
}

var proof = new JsonObject
{
    ["host_id"] = "dotnet",
    ["host"] = ".NET 8 (NuGet TraverseEmbedder 0.17.1: ExactModelHost + WasmtimeRuntimeBridge)",
    ["sdk"] = "TraverseEmbedder@0.17.1",
    ["platform"] = "local",
    ["architecture_note"] = "TraverseEmbedder 0.17.1 ships ExactModelHost (native libtraverse_dotnet_host.so) for Spec 138 model governance and WasmtimeRuntimeBridge for stateless catalog WASM capabilities, but does not yet expose BundleEmbedder.activateMediatedConnector for catalog model.execute WASM guests.",
    ["model_pin"] = vector["pin"]!.DeepClone(),
    ["capabilities"] = spec["capabilities"]!.DeepClone(),
    ["scenarios"] = results,
};
File.WriteAllText(
    Path.Join(root, "proof", "dotnet.json"),
    proof.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n"
);
