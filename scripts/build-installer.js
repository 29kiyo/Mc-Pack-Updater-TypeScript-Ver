// Inno Setup でインストーラー（release/MC-Pack-Updater-Setup.exe）を作る。
//  事前に release/win-unpacked が必要（`npm run dist:dir`。`npm run dist:installer` なら一括で実行）。
//  Inno Setup 6 以降が必要: https://jrsoftware.org/isinfo.php  （winget install JRSoftware.InnoSetup）
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
// 通常のインストール先（"Inno Setup 6"、"Inno Setup 7" など）から ISCC.exe を探す
function findInDirs() {
  const bases = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs"),
  ].filter(Boolean);
  const found = [];
  for (const base of bases) {
    let names = [];
    try { names = fs.readdirSync(base); } catch { /* 読めないフォルダは無視 */ }
    for (const n of names.filter((x) => /^Inno Setup \d/i.test(x))) found.push(path.join(base, n, "ISCC.exe"));
  }
  return found.sort().reverse(); // 新しいバージョン（7 → 6）を優先
}
const candidates = [process.env.ISCC, ...findInDirs()].filter(Boolean);
const iscc = candidates.find((f) => fs.existsSync(f));

function fail(msg) { console.error(msg); process.exit(1); }

if (!iscc) {
  fail("Inno Setup (ISCC.exe) が見つかりません。\n  インストール: winget install JRSoftware.InnoSetup\n  別の場所にある場合は、環境変数 ISCC に ISCC.exe のパスを指定してください。");
}
if (!fs.existsSync(path.join(root, "release", "win-unpacked", "MC-Pack-Updater.exe"))) {
  fail("release/win-unpacked が見つかりません。先に `npm run dist:dir` を実行してください。");
}

// バージョンは package.json から（引数で上書き可: npm run installer -- 1.6.0）
const version = (process.argv[2] || require(path.join(root, "package.json")).version).replace(/^v/, "");
console.log(`Inno Setup: ${iscc}\nVersion   : ${version}`);

const r = spawnSync(iscc, [`/DMyAppVersion=${version}`, path.join(root, "installer", "MC-Pack-Updater.iss")], { stdio: "inherit" });
if (r.status !== 0) fail(`ISCC が失敗しました (exit ${r.status})`);

const out = path.join(root, "release", "MC-Pack-Updater-Setup.exe");
console.log(`\nOK: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
