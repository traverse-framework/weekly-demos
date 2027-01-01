import fs from "node:fs";
import path from "node:path";
import { NodeFsBundleLoader } from "traverse-embedder-web";
import { runHotSwap } from "./hotswap-core.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const proof = await runHotSwap({
  read: async (rel) => fs.readFileSync(path.join(root, rel)),
  loader: new NodeFsBundleLoader(),
  manifestPath: path.join(root, "bundle/app.manifest.json"),
  platform: "local",
  hostId: "node",
  hostLabel: "Node " + process.version,
  onScenario: (s) => console.log(s.id.padEnd(20), "route=" + s.active_route, "selected=" + s.selected, s.status, "digit=" + s.digit, "score=" + s.score_millis, "state=" + (s.downstream?.state ?? "-"), "pkg=" + s.package_status, "err=" + (s.error_reason ?? "-"), "reg=" + (s.registration ? s.registration.outcome + ":" + (s.registration.reason ?? "-") : "-"), s.ms + "ms"),
});
fs.mkdirSync(path.join(root, "proof"), { recursive: true });
fs.writeFileSync(path.join(root, "proof/node.json"), JSON.stringify(proof, null, 2) + "\n");
process.exit(0);
