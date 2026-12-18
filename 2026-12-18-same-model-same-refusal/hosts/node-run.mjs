import fs from "node:fs";
import path from "node:path";
import { NodeFsBundleLoader } from "traverse-embedder-web";
import { runModelConformance } from "./web-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = async (rel) => fs.readFileSync(path.join(root, rel));

const proof = await runModelConformance({
  read,
  loader: new NodeFsBundleLoader(),
  manifestPath: path.join(root, "bundle/app.manifest.json"),
  tamperedManifestPath: path.join(root, "bundle-tampered/app.manifest.json"),
  platform: "local",
  hostLabel: `Node ${process.version} (traverse-embedder-web@0.17.1 + NodeFsBundleLoader)`,
});

fs.writeFileSync(path.join(root, "proof/node.json"), JSON.stringify(proof, null, 2) + "\n");
for (const r of proof.results) {
  console.log(`${r.id.padEnd(32)} ${r.stage.padEnd(16)} reg=${String(r.registration_reason ?? "-").padEnd(18)} reason=${String(r.reason ?? "-").padEnd(24)} code=${String(r.code ?? "-").padEnd(22)} match=${r.output_match} (${r.ms}ms)`);
}
process.exit(0);
