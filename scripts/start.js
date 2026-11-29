// `npm start` 用の起動スクリプト。
//  以前は毎回「tsc 2回 + esbuild」を実行しており、起動前に30秒以上かかっていた。
//  ここでは、ソースが前回のビルドより新しいときだけ再ビルド（1秒未満）し、そうでなければすぐ起動する。
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const p = (...s) => path.join(root, ...s);

function newestMtime(dir) {
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const t = entry.isDirectory() ? newestMtime(full) : fs.statSync(full).mtimeMs;
    if (t > newest) newest = t;
  }
  return newest;
}

const outputs = ["dist/main/main.js", "dist/preload/preload.js", "dist/renderer/bundle.js", "dist/renderer/index.html", "dist/renderer/css/style.css"].map(f => p(f));
const sourceTime = Math.max(newestMtime(p("src")), fs.statSync(p("scripts/bundle.js")).mtimeMs);
const stale = outputs.some(f => !fs.existsSync(f) || fs.statSync(f).mtimeMs < sourceTime);

if (stale) {
  console.log("ソースが更新されているため、ビルドしてから起動します...");
  const r = spawnSync(process.execPath, [p("scripts/bundle.js")], { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const electron = require("electron"); // electron 本体の実行ファイルのパス
const child = spawn(electron, [root, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
