import fs from "node:fs";
import path from "node:path";
import { NodeFsBundleLoader } from "traverse-embedder-web";
import { runWorkflowSuite } from "./workflow-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = async (rel) => fs.readFileSync(path.join(root, rel));

const proof = await runWorkflowSuite({
  read,
  loader: new NodeFsBundleLoader(),
  manifestPath: path.join(root, "bundle/app.manifest.json"),
  platform: "local",
  hostId: "node",
  hostLabel: `Node ${process.version} (traverse-embedder-web@0.17.1 + NodeFsBundleLoader)`,
});

fs.writeFileSync(path.join(root, "proof/node.json"), JSON.stringify(proof, null, 2) + "\n");
for (const s of proof.scenarios) {
  const s1 = s.steps[0];
  console.log(
    `${s.id.padEnd(22)} outcome=${s.outcome.padEnd(26)} steps=${s.steps_executed}/4 downstream=${s.downstream_invocations} pkg_status=${String(s1.package_status).padEnd(10)} tensor=${(s1.tensor_sha256 ?? "-").slice(0, 12)} err=${s1.error_reason ?? "-"} fmt=${s.formatted_amount ?? "-"} (${s.ms}ms)`
  );
}
process.exit(0);
