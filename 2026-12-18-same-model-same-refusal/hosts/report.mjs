import fs from "node:fs";
import path from "node:path";
import { STYLES, renderReportBody } from "./render.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const cmp = JSON.parse(fs.readFileSync(path.join(root, "proof/compare.json"), "utf8"));
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Same model, same refusal · Traverse v${cmp.traverse_version} conformance report</title>
  <style>${STYLES}</style>
</head>
<body>
${renderReportBody(cmp, { interactive: false })}
</body>
</html>
`;
fs.mkdirSync(path.join(root, "docs"), { recursive: true });
fs.writeFileSync(path.join(root, "docs/report.html"), html);
console.log("wrote docs/report.html", html.length, "bytes");
