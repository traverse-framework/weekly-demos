import { FetchBundleLoader } from "traverse-embedder-web";
import { runWorkflowSuite } from "./workflow-core.mjs";

const BASE = Deno.env.get("BASE") ?? "http://127.0.0.1:8784";
const read = async (rel) => {
  const res = await fetch(`${BASE}/${rel}`);
  if (!res.ok) throw new Error(`fetch ${rel}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

const proof = await runWorkflowSuite({
  read,
  loader: new FetchBundleLoader(BASE),
  manifestPath: "bundle/app.manifest.json",
  platform: "browser",
  hostId: "deno",
  hostLabel: `Deno ${Deno.version.deno} (traverse-embedder-web@0.17.1 + FetchBundleLoader)`,
});

await Deno.writeTextFile("proof/deno.json", JSON.stringify(proof, null, 2) + "\n");
for (const s of proof.scenarios) {
  const s1 = s.steps[0];
  console.log(
    `${s.id.padEnd(22)} outcome=${s.outcome.padEnd(26)} steps=${s.steps_executed}/4 downstream=${s.downstream_invocations} pkg_status=${String(s1.package_status).padEnd(10)} tensor=${(s1.tensor_sha256 ?? "-").slice(0, 12)} err=${s1.error_reason ?? "-"} fmt=${s.formatted_amount ?? "-"} (${s.ms}ms)`
  );
}
Deno.exit(0);
