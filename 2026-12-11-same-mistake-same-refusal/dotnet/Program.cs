// .NET host for "same mistake, same refusal". Uses ONLY the published NuGet TraverseEmbedder 0.17.1:
// WasmtimeRuntimeBridge loads bundle/runtime/runtime.wasm (digest-checked) on Wasmtime .NET.
// Catalog WASM bytes go through the package's InMemoryRegistryCache, which checks the catalog digest.
// The package has no bundle loader: like its own conformance tests, this host builds the bridge
// init header per capability (one runtime.wasm instance per capability, as the web embedder does).
// Host glue, labeled: a target like "id@version" or an unknown id is sent to the runtime.wasm
// instance whose id it starts with (else the first one); the runtime decides what to do with it.
using System.Buffers.Binary;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Traverse.Embedder;

var root = Path.GetFullPath(args.Length > 0 ? args[0] : "..");
var pack = JsonNode.Parse(File.ReadAllText(Path.Join(root, "conformance", "refusals.json")))!;
var catalog = JsonNode.Parse(File.ReadAllText(Path.Join(root, "published", "catalog.json")))!;
string Trim(string? s, int n = 300) => s is null ? "" : s.Length > n ? s[..n] + "..." : s;

string InputText(JsonNode c)
{
    if (c["input_raw"] is JsonNode raw) return raw.GetValue<string>();
    var g = c["input_gen"]!; var o = g["base"]!.DeepClone().AsObject();
    o[g["pad_field"]!.GetValue<string>()] = new string(g["pad_char"]!.GetValue<string>()[0], g["pad_len"]!.GetValue<int>());
    return o.ToJsonString();
}

(WasmtimeBridgeClient Client, RuntimeTraverseEmbedder Emb) Open(string bundleDir, string capId)
{
    var bundleRoot = Path.Join(root, bundleDir);
    var runtimeBytes = File.ReadAllBytes(Path.Join(bundleRoot, "runtime", "runtime.wasm"));
    var runtimeDigest = "sha256:" + Convert.ToHexString(SHA256.HashData(runtimeBytes)).ToLowerInvariant();
    var m = JsonNode.Parse(File.ReadAllText(Path.Join(bundleRoot, "components", capId, "component.manifest.json")))!;
    var entry = catalog["capabilities"]!.AsArray().First(e => e!["contract"]!["id"]!.GetValue<string>() == capId)!;
    var ns = entry["contract"]!["namespace"]!.GetValue<string>(); var ver = m["capability_version"]!.GetValue<string>();
    var bytes = File.ReadAllBytes(Path.Join(bundleRoot, "components", capId, m["wasm_binary_path"]!.GetValue<string>()));
    // The package's own digest gate: Prepare refuses bytes whose sha256 differs from the catalog digest.
    var cache = new InMemoryRegistryCache();
    cache.Prepare(new RegistryCachePreparation(ns, capId, ver, "=" + ver, "catalog", "sha256:" + new string('0', 64),
        entry["contract"]!["artifact"]!["digest"]!.GetValue<string>(), bytes));
    var (wasm, _) = cache.ResolveOffline(ns, capId, "=" + ver);
    var bridge = new WasmtimeRuntimeBridge(new TraverseBundle(bundleRoot, runtimeDigest), fuelPerCall: 50_000_000);
    var client = new WasmtimeBridgeClient(bridge);
    var header = Encoding.UTF8.GetBytes(new JsonObject { ["capability_id"] = capId, ["capability_version"] = ver,
        ["service_type"] = "stateless", ["emits"] = new JsonArray(), ["host_placement_target"] = "local", ["permitted_targets"] = new JsonArray("local") }.ToJsonString());
    var payload = new byte[4 + header.Length + wasm.Length];
    BinaryPrimitives.WriteUInt32LittleEndian(payload, (uint)header.Length);
    header.CopyTo(payload, 4); wasm.CopyTo(payload, 4 + header.Length);
    var ready = Encoding.UTF8.GetString(client.Initialize(payload));
    if (!ready.Contains("\"ready\"")) throw new Exception("init failed: " + ready);
    return (client, new RuntimeTraverseEmbedder(client));
}
var capIds = pack["capabilities"]!.AsArray().Select(c => c!["id"]!.GetValue<string>()).ToList();
// Fresh runtime.wasm instances per case: a trap in one case (seen with oversized and malformed input)
// leaves that Wasmtime instance unusable, and cases must not leak into each other.
Dictionary<string, (WasmtimeBridgeClient, RuntimeTraverseEmbedder)> Fresh() => capIds.ToDictionary(id => id, id => Open("bundle", id));
(WasmtimeBridgeClient Client, RuntimeTraverseEmbedder Emb) Route(Dictionary<string, (WasmtimeBridgeClient, RuntimeTraverseEmbedder)> hs, string target)
    => hs.TryGetValue(target, out var h) ? h : hs.FirstOrDefault(kv => target.StartsWith(kv.Key)).Value is var v && v.Item1 is not null ? v : hs.First().Value;

JsonObject Submit(WasmtimeBridgeClient client, string target, string inputText)
{
    var r = new JsonObject();
    var req = "{\"target_id\":" + JsonSerializer.Serialize(target) + ",\"input\":" + inputText + "}";
    JsonNode? resp;
    try { resp = JsonNode.Parse(Encoding.UTF8.GetString(client.Submit(Encoding.UTF8.GetBytes(req)))); }
    catch (TraverseBridgeException e) { r["stage"] = "submit"; r["code"] = Code(e.Message); r["message"] = Trim(e.Message); r["bridge_status"] = e.Status; r["events"] = new JsonArray(); return r; }
    var evs = new JsonArray(); JsonNode? output = null; string? errCode = null, errMsg = null;
    while (client.NextEvent() is { } bytes)
    {
        var ev = JsonNode.Parse(bytes)!;
        var type = ev["type"]?.GetValue<string>() ?? ev["event_type"]?.GetValue<string>() ?? ev["status"]?.GetValue<string>();
        if (type == "capability_result" && ev["data"]?["status"]?.ToString() == "failed") { var t = ev["data"]?["error"]?.ToString() ?? ""; errCode = Code(t); errMsg = t; }
        else if (type == "capability_result") output = ev["output"]?.DeepClone() ?? ev["data"]?["output"]?.DeepClone();
        if (type is "error" or "capability_failed") { var e = ev["error"] ?? ev["data"]?["error"]; errCode = e?["code"]?.ToString() ?? Code(e?.ToString() ?? ""); errMsg = e?["message"]?.ToString() ?? e?.ToString(); }
        evs.Add(type);
        if (type is "capability_result" or "error" or "capability_failed") r["raw_terminal_event"] = Trim(ev.ToJsonString(), 400);
    }
    var status = resp?["status"]?.GetValue<string>();
    if (resp?["error"] is JsonNode re && errCode is null) { r["stage"] = "submit"; r["code"] = Code(re.ToString()); r["message"] = Trim(re.ToString()); }
    else if (errCode is not null) { r["stage"] = "event"; r["code"] = errCode; r["message"] = Trim(errMsg); }
    else if (output is not null) { r["stage"] = "completed"; r["output"] = output; }
    else { r["stage"] = "no_result"; r["code"] = null; r["message"] = Trim(resp?.ToJsonString()); }
    r["submit_status"] = status; r["events"] = evs;
    return r;
}
static string Code(string text)
{
    try { if (JsonNode.Parse(text) is JsonObject o) { var e = o["error"] ?? o["code"]; if (e is JsonValue v) return v.ToString().Split(':')[0]; if (e?["code"] is JsonNode c) return c.ToString(); } } catch (JsonException) { }
    var t = text.Trim(); var i = t.IndexOf(':'); return (i > 0 ? t[..i] : t).Trim('"', '{', ' ');
}

var results = new JsonArray();
var sw = Stopwatch.StartNew();
foreach (var c in pack["cases"]!.AsArray())
{
    var id = c!["id"]!.GetValue<string>(); var op = c["op"]?.GetValue<string>() ?? "submit"; var target = c["target"]!.GetValue<string>();
    var text = InputText(c); var t0 = Stopwatch.StartNew();
    JsonObject r;
    try
    {
        switch (op)
        {
            case "after_shutdown":
            {
                var h = Open("bundle", target); h.Emb.Shutdown();
                try { r = Submit(h.Client, target, text); } catch (Exception e) { r = new JsonObject { ["stage"] = "submit", ["code"] = Code(e.Message), ["message"] = Trim(e.Message), ["exception"] = e.GetType().Name }; }
                break;
            }
            case "tampered":
                try { var h = Open("bundle-tampered", target); r = Submit(h.Client, target, text); r["note"] = "tampered bytes initialized"; }
                catch (RegistryCacheException e) { r = new JsonObject { ["stage"] = "init", ["code"] = e.Code, ["message"] = Trim(e.Message), ["exception"] = "RegistryCacheException" }; }
                break;
            case "strict_posture":
                r = Submit(Route(Fresh(), target).Client, target, text);
                r["note"] = "NuGet TraverseEmbedder 0.17.1 has no security posture or signature requirement for capability artifacts; digest check only";
                break;
            default:
                r = Submit(Route(Fresh(), target).Client, target, text);
                break;
        }
    }
    catch (Exception e) { r = new JsonObject { ["stage"] = "submit", ["code"] = e.GetType().Name == "TrapException" ? "wasm_trap" : Code(e.Message), ["message"] = Trim(e.Message), ["exception"] = e.GetType().Name }; }
    r["events"] ??= new JsonArray();
    var rec = new JsonObject { ["id"] = id, ["target"] = target, ["input_bytes"] = Encoding.UTF8.GetByteCount(text) };
    foreach (var kv in r.ToList()) { r.Remove(kv.Key); rec[kv.Key] = kv.Value; }
    rec["ms"] = Math.Round(t0.Elapsed.TotalMilliseconds, 1);
    results.Add(rec);
    Console.WriteLine($"{id} {rec["stage"],-10} {rec["code"],-28} {Trim(rec["output"]?.ToJsonString() ?? rec["message"]?.ToString(), 70)}");
}
var proof = new JsonObject
{
    ["host"] = $".NET {Environment.Version} on {System.Runtime.InteropServices.RuntimeInformation.OSDescription.Trim()} (NuGet TraverseEmbedder 0.17.1, Wasmtime .NET)",
    ["engine"] = "Wasmtime .NET running runtime.wasm (bridge 1.1.0)", ["platform"] = "linux",
    ["wall_ms"] = sw.ElapsedMilliseconds, ["results"] = results,
};
File.WriteAllText(Path.Join(root, "proof", "dotnet.json"), proof.ToJsonString(new JsonSerializerOptions(JsonSerializerOptions.Default) { WriteIndented = true }) + "\n");
