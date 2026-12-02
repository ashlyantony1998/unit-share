// Bundles the React app into ../public (hashed JS file + index.html). Run: npm install && npm run build
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const out = path.join(__dirname, "..", "public");
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/^app\.[0-9a-f]+\.js$/.test(f)) fs.unlinkSync(path.join(out, f));

const result = esbuild.buildSync({
  entryPoints: [path.join(__dirname, "main.jsx")], bundle: true, minify: true, format: "iife", write: false,
  nodePaths: (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean), jsx: "automatic", loader: { ".js": "jsx" }, define: { "process.env.NODE_ENV": '"production"' }, target: "es2019",
});
const code = result.outputFiles[0].text;
const hash = crypto.createHash("sha256").update(code).digest("hex").slice(0, 10);
const name = `app.${hash}.js`;
fs.writeFileSync(path.join(out, name), code);
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0F1D24">
<title>UnitShare</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230F1D24'/%3E%3Cpath d='M18 4L8 18h7l-1 10 10-14h-7z' fill='%23F2B93B'/%3E%3C/svg%3E">
<style>*{box-sizing:border-box}html,body{margin:0}body{background:#EAF0F2}@media (prefers-color-scheme:dark){body{background:#0C171D}}</style>
</head>
<body>
<div id="root"></div>
<noscript>UnitShare needs JavaScript to run.</noscript>
<script src="/${name}"></script>
</body>
</html>
`);
console.log("built", name, (code.length / 1024).toFixed(0) + " KB");
