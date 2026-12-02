// Bundles the Claude-artifact build into one self-contained HTML file: dist/UnitShare.html
const esbuild = require("esbuild"), fs = require("fs"), path = require("path");
const r = esbuild.buildSync({ entryPoints: [path.join(__dirname, "art-main.jsx")], bundle: true, minify: true, format: "iife", write: false,
  nodePaths: (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean), jsx: "automatic", loader: { ".js": "jsx" }, define: { "process.env.NODE_ENV": '"production"' }, target: "es2019" });
const code = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
fs.mkdirSync(path.join(__dirname, "..", "dist"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "dist", "UnitShare.html"), `<title>UnitShare</title>
<style>*{box-sizing:border-box}html,body{margin:0}body{background:#EAF0F2}@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) body{background:#0C171D}}:root[data-theme="dark"] body{background:#0C171D}</style>
<div id="root"></div>
<script>${code}</script>
`);
console.log("ok", (code.length / 1024).toFixed(0) + " KB");
