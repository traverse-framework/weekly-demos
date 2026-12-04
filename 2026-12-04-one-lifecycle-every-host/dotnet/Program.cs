// .NET host for the one-lifecycle demo. Uses ONLY the published NuGet TraverseEmbedder 0.17.1:
// WasmtimeRuntimeBridge loads bundle/runtime/runtime.wasm (digest-checked) on Wasmtime .NET, and
// RuntimeTraverseEmbedder drives the bridge 1.1 compatible lifecycle. The package has no bundle
// loader: like its own conformance tests, this host builds the bridge init header per capability
// (one runtime.wasm instance per capability, the same as the web embedder does internally).
using System.Buffers.Binary;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Traverse.Embedder;

var root = Path.GetFullPath(args.Length > 0 ? args[0] : "..");
var bundleRoot = Path.Join(root, "bundle");
var runtimeBytes = File.ReadAllBytes(Path.Join(bundleRoot, "runtime", "runtime.wasm"));
var runtimeDigest = "sha256:" + Convert.ToHexString(SHA256.HashData(runtimeBytes)).ToLowerInvariant();
var scenario = JsonNode.Parse(File.ReadAllText(Path.Join(root, "scenario.json")))!;
const string HostPlatform = "linux";

(WasmtimeBridgeClient Client, RuntimeTraverseEmbedder Emb) Open(string headerJson, byte[]? artifact = null)
{
    var bridge = new WasmtimeRuntimeBridge(new TraverseBundle(bundleRoot, runtimeDigest), fuelPerCall: 50_000_000);
    var client = new WasmtimeBridgeClient(bridge);
    var header = Encoding.UTF8.GetBytes(headerJson);
    artifact ??= [];
    var payload = new byte[4 + header.Length + artifact.Length];
    BinaryPrimitives.WriteUInt32LittleEndian(payload, (uint)header.Length);
    header.CopyTo(payload, 4); artifact.CopyTo(payload, 4 + header.Length);
    var ready = Encoding.UTF8.GetString(client.Initialize(payload));
    if (!ready.Contains("\"ready\"")) throw new Exception("init failed: " + ready);
    return (client, new RuntimeTraverseEmbedder(client));
}
JsonNode Manifest(string capId) => JsonNode.Parse(File.ReadAllText(Path.Join(bundleRoot, "components", capId, "component.manifest.json")))!;
string CompatHeader(string capId)
{
    var m = Manifest(capId);
    return new JsonObject { ["capability_id"] = capId, ["capability_version"] = "1.0.0", ["execution_mode"] = "compatible",
        ["platforms"] = m["platforms"]!.DeepClone(), ["host_platform"] = HostPlatform }.ToJsonString();
}
// One runtime.wasm instance per compatible capability.
var hosts = new Dictionary<string, (WasmtimeBridgeClient Client, RuntimeTraverseEmbedder Emb)>
{
    ["demo.checkout-scanner"] = Open(CompatHeader("demo.checkout-scanner")),
    ["demo.ios-haptics"] = Open(CompatHeader("demo.ios-haptics")),
};
var scanner = hosts["demo.checkout-scanner"];

string? Code(Exception e)
{
    // runtime text is "code" or "code: detail"; the web embedder splits it the same way (runtimeCompatibleError)
    try { if (JsonNode.Parse(e.Message)?["error"]?.GetValue<string>() is { } err) return err.Split(':')[0]; } catch (JsonException) { }
    var m = Regex.Match(e.Message, "(compatible_instance_not_active|compatible_instance_active|platform_not_supported|input_not_canonicalizable|capability_not_compatible|compatible_lifecycle_required|runtime_stopped|invalid_input|invalid_state|target_not_found)");
    return m.Success ? m.Value : e.Message;
}
JsonArray Events(RuntimeTraverseEmbedder emb)
{
    var arr = new JsonArray();
    foreach (var e in emb.Subscribe())
    {
        if (e.EventType == "state_changed" && e.Output is { } o)
        {
            var d = JsonNode.Parse(o)!.AsObject();
            var ev = new JsonObject { ["type"] = "state_changed", ["state"] = d["state"]?.DeepClone(), ["capability_id"] = d["capability_id"]?.DeepClone(), ["instance_id"] = d["instance_id"]?.DeepClone() };
            if (d.ContainsKey("input")) ev["input"] = d["input"]!.DeepClone();
            arr.Add(ev);
        }
        else arr.Add(new JsonObject { ["type"] = e.EventType ?? e.Status, ["code"] = null, ["raw_status"] = e.Status });
    }
    return arr;
}
var ids = new Dictionary<string, string>();
var steps = new JsonArray();
var sw = Stopwatch.StartNew();
foreach (var s in scenario["steps"]!.AsArray())
{
    var id = s!["id"]!.GetValue<string>(); var op = s["op"]!.GetValue<string>();
    var t0 = Stopwatch.StartNew();
    var r = new JsonObject { ["id"] = id, ["op"] = op };
    string? inst = s["instance"] is JsonValue iv && iv.TryGetValue<string>(out var refId) && ids.TryGetValue(refId[1..], out var got) ? got : null;
    var cap = s["capability"]?.GetValue<string>();
    var target = cap is not null && hosts.ContainsKey(cap) ? hosts[cap] : scanner; // unknown capability: ask the scanner's runtime
    JsonArray evs = [];
    try
    {
        switch (op)
        {
            case "start":
            {
                var o = target.Emb.CompatibleStart(cap!, s["input_raw"]!.GetValue<string>());
                r["status"] = o.Status; r["code"] = null; r["instance_id"] = o.InstanceId;
                if (o.InstanceId is { } i) ids[id] = i;
                break;
            }
            case "stop":
            case "kill":
            {
                var o = op == "stop" ? target.Emb.CompatibleStop(cap!, inst) : target.Emb.CompatibleKill(cap!, inst);
                r["status"] = o.Status; r["code"] = null; r["instance_id"] = inst;
                break;
            }
            case "submit":
            {
                // Raw bridge submit so the refusal is visible.
                var tgt = s["target"]!.GetValue<string>();
                var h = hosts[tgt];
                var req = "{\"target_id\":" + JsonSerializer.Serialize(tgt) + ",\"input\":" + s["input_raw"]!.GetValue<string>() + "}";
                var resp = JsonNode.Parse(Encoding.UTF8.GetString(h.Client.Submit(Encoding.UTF8.GetBytes(req))))!;
                r["status"] = resp["status"]?.GetValue<string>(); r["code"] = resp["error"]?.ToString();
                break;
            }
        }
    }
    catch (Exception e)
    {
        r["status"] = op == "submit" ? "rejected" : "error"; r["code"] = Code(e); r["instance_id"] = op is "stop" or "kill" ? inst : null;
        r["exception"] = e.GetType().Name + ": " + e.Message;
    }
    if (op is "start" or "stop" or "kill") foreach (var e in Events(target.Emb)) evs.Add(e!.DeepClone());
    r["events"] = evs;
    r["ms"] = Math.Round(t0.Elapsed.TotalMilliseconds, 1);
    steps.Add(r);
    Console.WriteLine($"{id,-26} {r["status"]} {r["code"]} {r["instance_id"]} {string.Join(",", evs.Select(e => e?["state"]?.ToString() ?? e?["type"]?.ToString()))}");
}
var proof = new JsonObject
{
    ["host"] = $".NET {Environment.Version} on {System.Runtime.InteropServices.RuntimeInformation.OSDescription.Trim()} (NuGet TraverseEmbedder 0.17.1, Wasmtime .NET)",
    ["engine"] = "Wasmtime .NET running runtime.wasm (bridge 1.1.0)",
    ["platform"] = HostPlatform, ["runtime_wasm"] = runtimeDigest, ["wall_ms"] = sw.ElapsedMilliseconds, ["steps"] = steps,
};
File.WriteAllText(Path.Join(root, "proof", "dotnet.json"), proof.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n");
