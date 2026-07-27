import * as fs from "fs";
import * as path from "path";
import { BrowserWindow } from "electron";
import {
  findDlInfo, mrGetDeps, mrBestFile, httpGetJson, findPlugin, createRequestCache, RequestCache, cachedGetVersions,
  mrBulkLatestVersionsByHash, sha1File,
} from "./api";
import { downloadFile } from "./download";
import { readJarMeta, readPluginJarMeta } from "./jar";
import { MODRINTH_API, MR_MOD, PLUGIN_LOADER_MAP, DL_BOTH, DL_CF_FIRST, DL_MR } from "../shared/constants";

export interface WorkerHandle { cancelled: boolean; }

// ── 並列処理プール ──────────────────────────────────────────
// Node.jsはシングルスレッドだが、この処理はほぼ全てネットワークI/O
// （API問い合わせ・ダウンロード）であるため、複数を同時に処理することで
// 体感速度が大きく向上する。concurrency（同時実行数）は設定画面から変更可能。
async function runPool<T>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  const n = Math.max(1, Math.min(concurrency || 1, items.length || 1));
  let cursor = 0;
  const runners = Array.from({ length: n }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

function send(win: BrowserWindow, channel: string, payload: any) {
  if (!win.isDestroyed()) win.webContents.send(channel, payload);
}

function ts(): string {
  const d = new Date();
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

async function doDownload(
  win: BrowserWindow, logKey: string, url: string, dest: string, name: string, source: string,
  oldPath: string | null, deleteOld: boolean, deleteFail: boolean,
): Promise<boolean> {
  try {
    send(win, "log", { key: logKey, msg: `  ⬇ DL中 [${source}]: ${path.basename(dest)}`, tag: "" });
    await downloadFile(url, dest, (p) => send(win, "status", `DL: ${name.slice(0, 18)} ${(p * 100).toFixed(0)}%`));
    if (deleteOld && oldPath && fs.existsSync(oldPath) && path.resolve(dest) !== path.resolve(oldPath)) {
      fs.unlinkSync(oldPath);
      send(win, "log", { key: logKey, msg: `  🗑 旧ファイル削除: ${path.basename(oldPath)}`, tag: "warn" });
    }
    send(win, "log", { key: logKey, msg: "  ✅ 完了", tag: "ok" });
    return true;
  } catch (e: any) {
    send(win, "log", { key: logKey, msg: `  ❌ DL失敗: ${e.message ?? e}`, tag: "err" });
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch { /* ignore */ }
    if (deleteFail && oldPath && fs.existsSync(oldPath)) {
      try { fs.unlinkSync(oldPath); send(win, "log", { key: logKey, msg: `  🗑 失敗ファイル削除: ${path.basename(oldPath)}`, tag: "warn" }); }
      catch { /* ignore */ }
    }
    return false;
  }
}

// ══════════════════════════════════════════════════════════════
// Mod / RP / Shader 一括アップデート（mod_updater.py: _worker の移植）
// ══════════════════════════════════════════════════════════════
export interface ModTask {
  item: { filename: string; path: string; name: string; mod_id?: string; version?: string; _ver_override?: string | null };
  outDir: string;
  mrType: string; // mod | resourcepack | shader
  cfClass: number;
  key: "mod" | "rp" | "shader";
}

export interface RunOptions {
  mcVer: string; loader: string; mode: string; cfKey: string;
  deleteOld: boolean; deleteFailed: boolean; autoDeps: boolean; strictDeps: boolean;
  backupMode: boolean; backupDir: string; singleType: string | null;
  concurrency: number;
}

export async function runModBatch(win: BrowserWindow, handle: WorkerHandle, tasks: ModTask[], opt: RunOptions) {
  const results: Record<string, { ok: string[]; fail: string[] }> = {
    mod: { ok: [], fail: [] }, rp: { ok: [], fail: [] }, shader: { ok: [], fail: [] },
  };
  const doneDeps = new Set<string>();
  const reqCache = createRequestCache();
  const backupTs = ts();
  const backupSubdirs: Record<string, string> = {};

  const resolveOutDir = (key: string, originalDir: string): string => {
    if (!opt.backupMode) return originalDir;
    if (!backupSubdirs[key]) {
      let out: string;
      if (opt.singleType) {
        out = path.join(opt.backupDir, `v${opt.mcVer}_${opt.singleType}_${backupTs}`);
      } else {
        const subMap: Record<string, string> = { mod: "mods", rp: "resourcepacks", shader: "shaderpacks" };
        out = path.join(opt.backupDir, `v${opt.mcVer}_${backupTs}`, subMap[key] ?? key);
      }
      fs.mkdirSync(out, { recursive: true });
      backupSubdirs[key] = out;
    }
    return backupSubdirs[key];
  };

  if (opt.backupMode) {
    if (!opt.backupDir || !fs.existsSync(opt.backupDir) || !fs.statSync(opt.backupDir).isDirectory()) {
      send(win, "fatal", "バックアップ出力先フォルダが設定されていないか存在しません。\n全体設定タブで有効なフォルダを指定してください。");
      return { results, cancelled: false };
    }
    const label = opt.singleType ? `v${opt.mcVer}_${opt.singleType}_${backupTs}/` : `v${opt.mcVer}_${backupTs}/`;
    send(win, "log", { key: "sys", msg: `💾 バックアップモード ON → ${label}`, tag: "info" });
  }

  // ── バルク事前解決 ──────────────────────────────────────────
  // ローカルに既存ファイルがある Mod タスクはハッシュで一括問い合わせできる。
  // 1回のAPI呼び出しで全Modを解決できるため、後段の個別 findDlInfo 呼び出し
  // （プロジェクト特定+バージョン取得＝1件あたり最大2〜3リクエスト）を丸ごと
  // 省略できる。ハッシュがヒットしなかった分だけ通常の個別検索にフォールバックする。
  const doMr = opt.mode === DL_BOTH || opt.mode === DL_CF_FIRST || opt.mode === DL_MR;
  const bulkVersionByFilename = new Map<string, any>();
  if (doMr) {
    const hashToFilename = new Map<string, string>();
    for (const t of tasks) {
      if (t.mrType !== MR_MOD || t.item._ver_override) continue;
      if (!t.item.path || !fs.existsSync(t.item.path)) continue;
      try {
        hashToFilename.set(sha1File(t.item.path), t.item.filename);
      } catch { /* ハッシュ計算失敗時は個別検索にフォールバック */ }
    }
    if (hashToFilename.size) {
      send(win, "log", { key: "mod", msg: `🚀 バルク解決: ${hashToFilename.size} 件のModを1リクエストで問い合わせ中...`, tag: "info" });
      const bulkResult = await mrBulkLatestVersionsByHash(Array.from(hashToFilename.keys()), opt.loader, opt.mcVer);
      for (const [hash, filename] of hashToFilename) {
        const vo = bulkResult.get(hash);
        if (vo) bulkVersionByFilename.set(filename, vo);
      }
      send(win, "log", { key: "mod", msg: `✅ バルク解決: ${bulkVersionByFilename.size}/${hashToFilename.size} 件が即座に見つかりました（残りは個別検索）`, tag: "ok" });
    }
  }

  let completed = 0;
  let started = 0;
  await runPool(tasks, opt.concurrency, async (task) => {
    if (handle.cancelled) return;
    const myIdx = started++;
    const { item, outDir, mrType, cfClass, key } = task;
    const name = item.name || item.filename;
    const kindLbl = { mod: "Mod", rp: "RP", shader: "Shader" }[key];
    send(win, "status", `${myIdx + 1}/${tasks.length}: [${kindLbl}] ${name.slice(0, 22)}`);
    send(win, "log", { key, msg: `\n── ${name} ──`, tag: "info" });
    const logCb = (msg: string, tag = "") => send(win, "log", { key, msg, tag });

    const bulkVo = bulkVersionByFilename.get(item.filename);
    let r: { dlUrl: string | null; dlFname: string | null; source: string | null; versionObj: any | null };
    if (bulkVo) {
      const [du, df] = mrBestFile(bulkVo);
      r = { dlUrl: du, dlFname: df, source: "Modrinth", versionObj: bulkVo };
      logCb(`  ✓ Modrinth（一括解決）: ${df}`, "ok");
    } else {
      r = await findDlInfo(name, item.mod_id ?? "", item.path, opt.mcVer, opt.loader, opt.mode, opt.cfKey, mrType, cfClass, logCb, item._ver_override ?? null, reqCache);
    }

    if (r.dlUrl && r.dlFname) {
      const actualDir = resolveOutDir(key, outDir);
      const dest = path.join(actualDir, r.dlFname);
      const doDelOld = (mrType === MR_MOD ? opt.deleteOld : false) && !opt.backupMode;
      const doDelFail = (mrType === MR_MOD ? opt.deleteFailed : false) && !opt.backupMode;
      const oldPath = opt.backupMode ? null : item.path;
      const success = await doDownload(win, key, r.dlUrl, dest, name, r.source ?? "?", oldPath, doDelOld, doDelFail);
      if (success) {
        results[key].ok.push(name);
        if (mrType === MR_MOD && opt.autoDeps && r.versionObj) {
          for (const [depPid, depVid] of mrGetDeps(r.versionObj)) {
            if (doneDeps.has(depPid)) continue;
            doneDeps.add(depPid);
            send(win, "log", { key, msg: `  🔗 依存Mod: ${depPid}`, tag: "info" });
            try {
              let du: string | null = null, df: string | null = null;
              if (opt.strictDeps && depVid) {
                send(win, "log", { key, msg: `  🔗 指定バージョン: ${depVid}`, tag: "info" });
                const vData = await httpGetJson(`${MODRINTH_API}/version/${depVid}`);
                [du, df] = mrBestFile(vData);
                if (du && df && !opt.backupMode) {
                  try {
                    const slug = (await httpGetJson(`${MODRINTH_API}/project/${depPid}`)).slug ?? "";
                    for (const fn of fs.readdirSync(outDir)) {
                      if (!fn.toLowerCase().endsWith(".jar")) continue;
                      const fp = path.join(outDir, fn);
                      const m = readJarMeta(fp);
                      if (m.mod_id === slug && fn !== df) {
                        send(win, "log", { key, msg: `  🔗 バージョン不足のため差し替え: ${fn}`, tag: "warn" });
                        try { fs.unlinkSync(fp); } catch { /* ignore */ }
                        break;
                      }
                    }
                  } catch { /* ignore */ }
                }
              } else {
                const vs = await cachedGetVersions(reqCache, depPid, opt.mcVer, opt.loader, MR_MOD);
                if (vs.length) [du, df] = mrBestFile(vs[0]);
              }
              if (du && df) {
                const ddest = path.join(actualDir, df);
                if (fs.existsSync(ddest)) {
                  send(win, "log", { key, msg: `  🔗 既存: ${df}`, tag: "ok" });
                } else {
                  await doDownload(win, key, du, ddest, df, "Modrinth", null, false, doDelFail);
                  const depItem = { filename: df, path: ddest, name: df, mod_id: "", version: "", loader: "" };
                  send(win, "add-item", { key, item: depItem });
                  results[key].ok.push(`[依存] ${df}`);
                }
              } else {
                send(win, "log", { key, msg: "  🔗 依存Mod: 対応バージョンなし", tag: "warn" });
              }
            } catch (e: any) {
              send(win, "log", { key, msg: `  🔗 依存エラー: ${e.message ?? e}`, tag: "err" });
            }
          }
        }
      } else {
        results[key].fail.push(name);
      }
    } else {
      results[key].fail.push(name);
      send(win, "log", { key, msg: "  ❌ スキップ（対応バージョンなし）", tag: "err" });
      if (opt.deleteFailed && !opt.backupMode && mrType === MR_MOD && item.path && fs.existsSync(item.path)) {
        try { fs.unlinkSync(item.path); send(win, "log", { key, msg: `  🗑 失敗ファイル削除: ${item.filename}`, tag: "warn" }); }
        catch { /* ignore */ }
      }
    }
    completed++;
    send(win, "progress", completed);
  });
  if (handle.cancelled) send(win, "log", { key: "mod", msg: "\n⏹ ユーザーによって中止されました", tag: "warn" });

  for (const [key, lbl] of [["mod", "🧩 Mod"], ["rp", "🎨 ResourcePack"], ["shader", "✨ Shader"]] as const) {
    const { ok, fail } = results[key];
    if (!ok.length && !fail.length) continue;
    send(win, "log", { key, msg: `\n${"═".repeat(40)}`, tag: "info" });
    send(win, "log", { key, msg: `${lbl} 結果`, tag: "info" });
    send(win, "log", { key, msg: `✅ 成功: ${ok.length} 件`, tag: "ok" });
    for (const n of ok) send(win, "log", { key, msg: `   ✓ ${n}`, tag: "ok" });
    if (fail.length) {
      send(win, "log", { key, msg: `❌ 失敗: ${fail.length} 件`, tag: "err" });
      for (const n of fail) send(win, "log", { key, msg: `   ✗ ${n}`, tag: "err" });
    } else {
      send(win, "log", { key, msg: "🎉 全て完了！", tag: "ok" });
    }
  }
  return { results, cancelled: handle.cancelled };
}

// ══════════════════════════════════════════════════════════════
// Mod検索タブ ダウンロード（_search_worker の移植）
// ══════════════════════════════════════════════════════════════
export interface SearchItem { iid: string; name: string; ver_override?: string | null; }
export interface SearchOptions {
  outDir: string; mcVer: string; loader: string; mode: string; cfKey: string;
  mrType: string; cfClass: number; autoDeps: boolean; strictDeps: boolean;
  concurrency: number;
}

export async function runSearchBatch(win: BrowserWindow, handle: WorkerHandle, items: SearchItem[], opt: SearchOptions) {
  const doneDeps = new Set<string>();
  const reqCache = createRequestCache();
  const okList: string[] = []; const failList: string[] = [];

  let completed = 0;
  let started = 0;
  await runPool(items, opt.concurrency, async (item) => {
    if (handle.cancelled) return;
    const myIdx = started++;
    send(win, "search-item-status", { iid: item.iid, status: "🔄 検索中..." });
    send(win, "status", `${myIdx + 1}/${items.length}: ${item.name.slice(0, 24)}`);
    send(win, "search-log", { msg: `\n── ${item.name} ──`, tag: "info" });
    const logCb = (msg: string, tag = "") => send(win, "search-log", { msg, tag });

    const r = await findDlInfo(item.name, "", undefined, opt.mcVer, opt.loader, opt.mode, opt.cfKey, opt.mrType, opt.cfClass, logCb, item.ver_override ?? null, reqCache);

    if (r.dlUrl && r.dlFname) {
      const dest = path.join(opt.outDir, r.dlFname);
      try {
        send(win, "search-log", { msg: `  ⬇ DL中 [${r.source}]: ${r.dlFname}`, tag: "" });
        await downloadFile(r.dlUrl, dest, (p) => send(win, "status", `DL: ${item.name.slice(0, 18)} ${(p * 100).toFixed(0)}%`));
        send(win, "search-log", { msg: "  ✅ 完了", tag: "ok" });
        send(win, "search-item-status", { iid: item.iid, status: "✅ 完了" });
        okList.push(item.name);
        if (opt.autoDeps && r.versionObj) {
          for (const [depPid, depVid] of mrGetDeps(r.versionObj)) {
            if (doneDeps.has(depPid)) continue;
            doneDeps.add(depPid);
            send(win, "search-log", { msg: `  🔗 依存Mod: ${depPid}`, tag: "info" });
            try {
              let du: string | null = null, df: string | null = null;
              if (opt.strictDeps && depVid) {
                const vData = await httpGetJson(`${MODRINTH_API}/version/${depVid}`);
                [du, df] = mrBestFile(vData);
              } else {
                const vs = await cachedGetVersions(reqCache, depPid, opt.mcVer, opt.loader, MR_MOD);
                if (vs.length) [du, df] = mrBestFile(vs[0]);
              }
              if (du && df) {
                const ddest = path.join(opt.outDir, df);
                if (fs.existsSync(ddest)) {
                  send(win, "search-log", { msg: `  🔗 既存: ${df}`, tag: "ok" });
                } else {
                  await downloadFile(du, ddest);
                  send(win, "search-log", { msg: `  🔗 依存DL完了: ${df}`, tag: "ok" });
                  okList.push(`[依存] ${df}`);
                }
              } else {
                send(win, "search-log", { msg: "  🔗 依存Mod: 対応バージョンなし", tag: "warn" });
              }
            } catch (depE: any) {
              send(win, "search-log", { msg: `  🔗 依存エラー: ${depE.message ?? depE}`, tag: "err" });
            }
          }
        }
      } catch (e: any) {
        send(win, "search-log", { msg: `  ❌ DL失敗: ${e.message ?? e}`, tag: "err" });
        try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch { /* ignore */ }
        send(win, "search-item-status", { iid: item.iid, status: "❌ 失敗" });
        failList.push(item.name);
      }
    } else {
      send(win, "search-item-status", { iid: item.iid, status: "❌ 見つからず" });
      failList.push(item.name);
    }
    completed++;
    send(win, "progress", completed);
  });
  if (handle.cancelled) send(win, "search-log", { msg: "\n⏹ 中止されました", tag: "warn" });

  send(win, "search-log", { msg: `\n${"═".repeat(40)}`, tag: "info" });
  send(win, "search-log", { msg: `✅ 成功: ${okList.length} 件`, tag: "ok" });
  for (const n of okList) send(win, "search-log", { msg: `   ✓ ${n}`, tag: "ok" });
  if (failList.length) {
    send(win, "search-log", { msg: `❌ 失敗: ${failList.length} 件`, tag: "err" });
    for (const n of failList) send(win, "search-log", { msg: `   ✗ ${n}`, tag: "err" });
  } else {
    send(win, "search-log", { msg: "🎉 全て完了！", tag: "ok" });
  }
  return { okList, failList, cancelled: handle.cancelled };
}

// ══════════════════════════════════════════════════════════════
// プラグイン一括アップデート（plugin_updater.py: _worker の移植）
// ══════════════════════════════════════════════════════════════
export interface PluginItem {
  filename: string; path: string; name: string; depend: string[]; ver_override?: string | null;
}
export interface PluginRunOptions {
  outDir: string; loaderName: string; deleteOld: boolean; deleteFailed: boolean; autoDeps: boolean;
  backupMode: boolean; backupDir: string; existingNames: string[]; concurrency: number;
}

export async function runPluginBatch(win: BrowserWindow, handle: WorkerHandle, plugins: PluginItem[], opt: PluginRunOptions) {
  const loaders = PLUGIN_LOADER_MAP[opt.loaderName];
  const doneDeps = new Set<string>();
  const okList: string[] = []; const failList: string[] = [];
  const backupTs = ts();
  let backupDir: string | null = null;

  if (opt.backupMode) {
    if (!opt.backupDir || !fs.existsSync(opt.backupDir) || !fs.statSync(opt.backupDir).isDirectory()) {
      send(win, "fatal", "バックアップ出力先フォルダが設定されていないか存在しません。\n全体設定タブで有効なフォルダを指定してください。");
      return { okList, failList, cancelled: false };
    }
    backupDir = path.join(opt.backupDir, `plugin_${backupTs}`);
    fs.mkdirSync(backupDir, { recursive: true });
    send(win, "plugin-log", { msg: `💾 バックアップモード ON → plugin_${backupTs}`, tag: "info" });
  }
  const resolveOut = () => (opt.backupMode ? backupDir! : opt.outDir);

  let completed = 0;
  let started = 0;
  await runPool(plugins, opt.concurrency, async (plugin) => {
    if (handle.cancelled) return;
    const myIdx = started++;
    const name = plugin.name || plugin.filename;
    send(win, "status", `${myIdx + 1}/${plugins.length}: ${name.slice(0, 24)}`);
    send(win, "plugin-log", { msg: `\n── ${name} ──`, tag: "info" });
    const logCb = (msg: string, tag = "") => send(win, "plugin-log", { msg, tag });

    const r = await findPlugin(name, logCb, plugin.ver_override ?? null, loaders);

    if (r.dlUrl && r.dlFname) {
      const actualDir = resolveOut();
      const dest = path.join(actualDir, r.dlFname);
      const doDelOld = opt.deleteOld && !opt.backupMode;
      const doDelFail = opt.deleteFailed && !opt.backupMode;
      const oldPath = opt.backupMode ? null : plugin.path;
      const ok = await doDownload(win, "plugin", r.dlUrl, dest, name, "Modrinth", oldPath, doDelOld, doDelFail);
      if (ok) {
        okList.push(name);
        if (opt.autoDeps) {
          for (const depName of plugin.depend || []) {
            if (!depName || doneDeps.has(depName)) continue;
            doneDeps.add(depName);
            if (opt.existingNames.some(n => n.toLowerCase() === depName.toLowerCase())) {
              send(win, "plugin-log", { msg: `  🔗 前提プラグイン既存: ${depName}`, tag: "ok" });
              continue;
            }
            send(win, "plugin-log", { msg: `  🔗 前提プラグイン DL: ${depName}`, tag: "info" });
            const dr = await findPlugin(depName, logCb, null, loaders);
            if (dr.dlUrl && dr.dlFname && !fs.existsSync(path.join(actualDir, dr.dlFname))) {
              await doDownload(win, "plugin", dr.dlUrl, path.join(actualDir, dr.dlFname), depName, "Modrinth", null, false, doDelFail);
              okList.push(`[前提] ${depName}`);
            }
          }
        }
      } else {
        failList.push(name);
      }
    } else {
      failList.push(name);
      send(win, "plugin-log", { msg: "  ❌ スキップ", tag: "err" });
      if (opt.deleteFailed && !opt.backupMode && plugin.path && fs.existsSync(plugin.path)) {
        try { fs.unlinkSync(plugin.path); send(win, "plugin-log", { msg: "  🗑 失敗ファイル削除", tag: "warn" }); }
        catch { /* ignore */ }
      }
    }
    completed++;
    send(win, "progress", completed);
  });
  if (handle.cancelled) send(win, "plugin-log", { msg: "\n⏹ 中止されました", tag: "warn" });

  send(win, "plugin-log", { msg: `\n${"═".repeat(40)}`, tag: "info" });
  send(win, "plugin-log", { msg: `✅ 成功: ${okList.length} 件`, tag: "ok" });
  for (const n of okList) send(win, "plugin-log", { msg: `   ✓ ${n}`, tag: "ok" });
  if (failList.length) {
    send(win, "plugin-log", { msg: `❌ 失敗: ${failList.length} 件`, tag: "err" });
    for (const n of failList) send(win, "plugin-log", { msg: `   ✗ ${n}`, tag: "err" });
  } else {
    send(win, "plugin-log", { msg: "🎉 全て完了！", tag: "ok" });
  }
  return { okList, failList, cancelled: handle.cancelled };
}

// ══════════════════════════════════════════════════════════════
// プラグイン検索タブ ダウンロード（_psearch_worker の移植）
// ══════════════════════════════════════════════════════════════
export async function runPluginSearchBatch(win: BrowserWindow, handle: WorkerHandle, items: SearchItem[], outDir: string, loaderName: string, concurrency: number) {
  const loaders = PLUGIN_LOADER_MAP[loaderName];
  const okList: string[] = []; const failList: string[] = [];

  let completed = 0;
  let started = 0;
  await runPool(items, concurrency, async (item) => {
    if (handle.cancelled) return;
    const myIdx = started++;
    send(win, "psearch-item-status", { iid: item.iid, status: "🔄 検索中..." });
    send(win, "status", `${myIdx + 1}/${items.length}: ${item.name.slice(0, 24)}`);
    send(win, "psearch-log", { msg: `\n── ${item.name} ──`, tag: "info" });
    const logCb = (msg: string, tag = "") => send(win, "psearch-log", { msg, tag });

    const r = await findPlugin(item.name, logCb, item.ver_override ?? null, loaders);
    if (r.dlUrl && r.dlFname) {
      const dest = path.join(outDir, r.dlFname);
      try {
        send(win, "psearch-log", { msg: `  ⬇ DL中 [${loaderName}]: ${r.dlFname}`, tag: "" });
        await downloadFile(r.dlUrl, dest, (p) => send(win, "status", `DL: ${item.name.slice(0, 18)} ${(p * 100).toFixed(0)}%`));
        send(win, "psearch-log", { msg: "  ✅ 完了", tag: "ok" });
        send(win, "psearch-item-status", { iid: item.iid, status: "✅ 完了" });
        okList.push(item.name);
      } catch (e: any) {
        send(win, "psearch-log", { msg: `  ❌ DL失敗: ${e.message ?? e}`, tag: "err" });
        try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch { /* ignore */ }
        send(win, "psearch-item-status", { iid: item.iid, status: "❌ 失敗" });
        failList.push(item.name);
      }
    } else {
      send(win, "psearch-item-status", { iid: item.iid, status: "❌ 見つからず" });
      failList.push(item.name);
    }
    completed++;
    send(win, "progress", completed);
  });
  if (handle.cancelled) send(win, "psearch-log", { msg: "\n⏹ 中止されました", tag: "warn" });

  send(win, "psearch-log", { msg: `\n${"═".repeat(40)}`, tag: "info" });
  send(win, "psearch-log", { msg: `✅ 成功: ${okList.length} 件`, tag: "ok" });
  for (const n of okList) send(win, "psearch-log", { msg: `   ✓ ${n}`, tag: "ok" });
  if (failList.length) {
    send(win, "psearch-log", { msg: `❌ 失敗: ${failList.length} 件`, tag: "err" });
    for (const n of failList) send(win, "psearch-log", { msg: `   ✗ ${n}`, tag: "err" });
  } else {
    send(win, "psearch-log", { msg: "🎉 全て完了！", tag: "ok" });
  }
  return { okList, failList, cancelled: handle.cancelled };
}

// ══════════════════════════════════════════════════════════════
// プラグイン Loader 検査（_inspect_worker の移植）
// ══════════════════════════════════════════════════════════════
const PROXY_LOADERS = new Set(["velocity", "bungeecord_waterfall"]);
const PLUGIN_LOADER_TAGS = new Set(["bukkit_spigot_paper", "bukkit_spigot_paper+folia", "paper_folia", "sponge"]);
const LOADER_LABELS: Record<string, string> = {
  velocity: "Velocity",
  bungeecord_waterfall: "BungeeCord / Waterfall",
  paper_folia: "Paper / Folia",
  bukkit_spigot_paper: "Bukkit / Spigot / Paper / Purpur",
  "bukkit_spigot_paper+folia": "Bukkit / Spigot / Paper / Purpur / Folia",
  sponge: "Sponge",
};

export async function runInspect(win: BrowserWindow, folder: string, jars: string[]) {
  for (const fname of jars) {
    const info = readPluginJarMeta(path.join(folder, fname));
    const loaderStr = LOADER_LABELS[info.loader] ?? "—";
    let tag: "proxy" | "plugin" | "unknown" = "unknown";
    if (PROXY_LOADERS.has(info.loader)) tag = "proxy";
    else if (PLUGIN_LOADER_TAGS.has(info.loader)) tag = "plugin";
    send(win, "inspect-row", { name: info.name || fname, iid: fname, loaders: loaderStr, tag });
  }
  send(win, "inspect-done", null);
}

// ══════════════════════════════════════════════════════════════
// バージョン一覧取得（FileListPanel「🔄 バージョン取得」用）
// ══════════════════════════════════════════════════════════════
export async function fetchModVersionOptions(item: { name: string; mod_id?: string; path?: string }, mcVer: string, loader: string, mrType: string) {
  const { mrFindProject, sha1File } = await import("./api");
  const sha1 = item.path && fs.existsSync(item.path) ? sha1File(item.path) : null;
  const pid = await mrFindProject(sha1, item.mod_id ?? "", item.name, mrType);
  if (!pid) return [];
  const p = new URLSearchParams({ game_versions: JSON.stringify([mcVer]) });
  if (mrType === MR_MOD) p.set("loaders", JSON.stringify([loader]));
  try {
    const versions = await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${p}`);
    return versions.map((v: any) => ({
      label: `${v.version_number ?? "?"}  [${(v.game_versions ?? ["?"]).slice(-1)[0]}]`,
      id: v.id,
    }));
  } catch { return []; }
}

export async function fetchPluginVersionOptions(name: string, loaders?: string[]) {
  const { mrSearchPlugin, mrGetPluginVersions } = await import("./api");
  const pid = await mrSearchPlugin(name);
  if (!pid) return [];
  const versions = await mrGetPluginVersions(pid, loaders);
  return versions.map((v: any) => ({
    label: `${v.version_number ?? "?"}  [${(v.loaders ?? ["?"])[0] ?? "?"}]`,
    id: v.id,
  }));
}
