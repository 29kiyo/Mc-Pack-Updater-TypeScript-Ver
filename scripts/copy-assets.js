// dist/ にビルドされない静的ファイル（HTML/CSS/アイコン等）をコピーする
const fs = require("fs");
const path = require("path");

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

const root = path.join(__dirname, "..");

// renderer の HTML / CSS
copyFileSafe(path.join(root, "src/renderer/index.html"), path.join(root, "dist/renderer/index.html"));
copyDir(path.join(root, "src/renderer/css"), path.join(root, "dist/renderer/css"));

function copyFileSafe(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

console.log("assets copied.");
