import { readFile, writeFile, mkdir } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { NodeFsBundleLoader } from "traverse-embedder-web";
import { runCheques } from "./cheque-core.mjs";
function nodeWorker() {
  const w = new Worker(new URL("./node-worker.mjs", import.meta.url));
  const adapter = { onmessage: null, onerror: null, postMessage: (m) => w.postMessage(m), terminate: () => { void w.terminate(); } };
  w.on("message", (data) => adapter.onmessage?.({ data })); w.on("error", (e) => adapter.onerror?.(e));
  return adapter;
}
await mkdir("proof", { recursive: true });
const t0 = Date.now();
const r = await runCheques({ read: async (p) => new Uint8Array(await readFile(p)), loader: new NodeFsBundleLoader(), manifestPath: "bundle/app.manifest.json", platform: "web", createWorker: nodeWorker });
const proof = { host: `node ${process.version}`, loader: "NodeFsBundleLoader (files)", model_worker: "worker_threads adapter", npm: "traverse-embedder-web@0.17.1", wall_ms: Date.now() - t0, ...r };
await writeFile("proof/node.json", JSON.stringify(proof, null, 2));
for (const c of r.cheques) console.log(c.id, c.written, "->", c.digits.map((d) => `${d.read}@${d.score_millis}:${d.state}`).join(" "), c.amount_read, c.decision, c.rule, c.formatted);
for (const f of r.freestyle) console.log("freestyle", f.failed_closed ? "FAILED CLOSED" : "!!OPEN", f.code, "|", f.label);
process.exit(0);
