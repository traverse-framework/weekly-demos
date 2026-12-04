// Static, self-contained report (no network, no modules) rendered from proof/*.json -> docs/report.html
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { renderReport, EXTRA_CSS, ORDER } from "./render.mjs";
const proofs = Object.fromEntries(ORDER.filter((h) => existsSync(`proof/${h}.json`)).map((h) => [h, JSON.parse(readFileSync(`proof/${h}.json`, "utf8"))]));
const compare = JSON.parse(readFileSync("proof/compare.json", "utf8"));
const css = readFileSync("public/styles.css", "utf8");
writeFileSync("docs/report.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>One lifecycle, every host · Traverse v0.17.1 · 2026-12-04</title><style>${css}${EXTRA_CSS}</style></head><body><main>${renderReport({ proofs, compare })}</main></body></html>`);
console.log("wrote docs/report.html");
