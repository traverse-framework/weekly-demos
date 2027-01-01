import { FetchBundleLoader } from "traverse-embedder-web";
import { runHotSwap } from "./hotswap-core.mjs";

const BASE = Deno.env.get("BASE") ?? "http://127.0.0.1:8785";
const read = async (rel) => {
  const res = await fetch(BASE + "/" + rel);
  if (!res.ok) throw new Error("fetch " + rel + ": " + res.status);
  return new Uint8Array(await res.arrayBuffer());
};
const proof = await runHotSwap({
  read, loader: new FetchBundleLoader(BASE), manifestPath: "bundle/app.manifest.json",
  platform: "browser", hostId: "deno", hostLabel: "Deno " + Deno.version.deno,
  onScenario: s => console.log(s.id.padEnd(20), "route=" + s.active_route, s.status, "digit=" + (s.digit ?? "-"), "err=" + (s.error_reason ?? "-"), "reg=" + (s.registration?.outcome ?? "-")),
});
await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2) + "\n");
Deno.exit(0);
