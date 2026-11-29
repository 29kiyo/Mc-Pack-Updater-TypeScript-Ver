// main / preload / renderer をそれぞれ 1 ファイルにまとめて dist/ へ出力する（esbuild）。
//  - main を 1 ファイルにすると、起動時に十数個のファイルを探して読み込む手間がなくなる
//  - ビルドは tsc を使わないため 1 秒未満（型チェックは `npm run typecheck`）
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const p = (...s) => path.join(root, ...s);

async function main() {
  const t0 = Date.now();
  fs.rmSync(p("dist"), { recursive: true, force: true }); // 古い成果物（以前の個別ファイル）を残さない

  const node = {
    bundle: true, platform: "node", target: "node20", format: "cjs",
    external: ["electron"], logLevel: "warning", legalComments: "none",
  };
  await Promise.all([
    esbuild.build({ ...node, entryPoints: [p("src/main/main.ts")], outfile: p("dist/main/main.js") }),
    esbuild.build({ ...node, entryPoints: [p("src/preload/preload.ts")], outfile: p("dist/preload/preload.js") }),
    esbuild.build({
      entryPoints: [p("src/renderer/ts/renderer.ts")], outfile: p("dist/renderer/bundle.js"),
      bundle: true, minify: true, platform: "browser", target: "chrome120", logLevel: "warning", legalComments: "none",
    }),
  ]);
  require("./copy-assets.js"); // index.html / css
  console.log(`bundled in ${Date.now() - t0}ms`);
}

main().catch((e) => { console.error(e); process.exit(1); });
