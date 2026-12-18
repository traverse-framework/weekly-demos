import { FetchBundleLoader } from "traverse-embedder-web";
import { runModelConformance } from "./web-core.mjs";

const BASE = (Deno.env.get("BASE") || "http://127.0.0.1:8783").replace(/\/$/, "");
const read = async (rel) => {
  const res = await fetch(`${BASE}/${rel}`);
  if (!res.ok) throw new Error(`fetch ${rel}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

const proof = await runModelConformance({
  read,
  loader: new FetchBundleLoader(BASE),
  manifestPath: "bundle/app.manifest.json",
  tamperedManifestPath: "bundle-tampered/app.manifest.json",
  platform: "browser",
  hostLabel: `Deno ${Deno.version.deno} (traverse-embedder-web@0.17.1 + FetchBundleLoader)`,
});

await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2) + "\n");
for (const r of proof.results) {
  console.log(`${r.id.padEnd(32)} ${r.stage.padEnd(16)} reg=${String(r.registration_reason ?? "-").padEnd(18)} reason=${String(r.reason ?? "-").padEnd(24)} code=${String(r.code ?? "-").padEnd(22)} match=${r.output_match} (${r.ms}ms)`);
}
Deno.exit(0);
