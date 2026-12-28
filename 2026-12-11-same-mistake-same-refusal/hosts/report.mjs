// Static, self-contained report (no network, no modules) rendered from proof/compare.json -> docs/report.html
import { readFileSync, writeFileSync } from "node:fs";
import { renderReport, EXTRA_CSS } from "./render.mjs";
const compare = JSON.parse(readFileSync("proof/compare.json", "utf8"));
const pack = JSON.parse(readFileSync("conformance/refusals.json", "utf8"));
const css = readFileSync("public/styles.css", "utf8");
writeFileSync("docs/report.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Same mistake, same refusal · Traverse v0.17.1 · 2026-12-11</title><style>${css}${EXTRA_CSS}</style></head><body><main>${renderReport({ compare, pack })}</main></body></html>`);
console.log("wrote docs/report.html");
