import { ipcMain, BrowserWindow, dialog, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { loadConfig, saveConfig } from "./config";
import { readJarMeta, readPluginJarMeta } from "./jar";
import { cleanName, fetchMcVersions } from "./api";
import {
  runModBatch, runSearchBatch, runPluginBatch, runInspect, runPluginSearchBatch,
  fetchModVersionOptions, fetchPluginVersionOptions,
  ModTask, RunOptions, SearchItem, SearchOptions, PluginItem, PluginRunOptions, WorkerHandle,
} from "./workers";
import { AppConfig, FileItem } from "../shared/constants";
import { listUndoSessions, revertUndoSession } from "./undo";
import { runHealthCheck } from "./health";

// 実行中ジョブの共有ハンドル。キャンセル時は cancelled を立てると同時に、
// 進行中のダウンロードも AbortController で即座に打ち切る。
const handle: WorkerHandle = { cancelled: false };
let activeController: AbortController | null = null;
let busy = false;

async function runJob<T>(fn: () => Promise<T>): Promise<T> {
  // 画面側でも二重実行は防いでいるが、main 側でも保証する（共有の handle を壊さないため）
  if (busy) throw new Error("別の処理を実行中です");
  busy = true;
  activeController = new AbortController();
  handle.cancelled = false;
  handle.signal = activeController.signal;
  try {
    return await fn();
  } finally {
    busy = false;
    activeController = null;
  }
}

const yieldToEventLoop = () => new Promise<void>(resolve => setImmediate(resolve));

function assertDir(dir: string, message: string) {
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(message);
}

let registered = false;

export function registerIpcHandlers(getWin: () => BrowserWindow | null, resourcePath: (...s: string[]) => string) {
  if (registered) return; // ウィンドウを作り直しても二重登録しない（ipcMain.handle は二重登録で例外になる）
  registered = true;

  const win = (): BrowserWindow => {
    const w = getWin();
    if (!w || w.isDestroyed()) throw new Error("ウィンドウが閉じられています");
    return w;
  };

  // ── 設定 ──────────────────────────────────────────────
  ipcMain.handle("config:load", () => loadConfig());
  ipcMain.handle("config:save", (_e, data: AppConfig) => saveConfig(data));

  // ── ダイアログ / シェル ────────────────────────────────
  ipcMain.handle("dialog:chooseFolder", async () => {
    const r = await dialog.showOpenDialog(win(), { properties: ["openDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:chooseFile", async (_e, filters: Electron.FileFilter[]) => {
    const r = await dialog.showOpenDialog(win(), { properties: ["openFile"], filters });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:saveFile", async (_e, defaultName: string) => {
    const r = await dialog.showSaveDialog(win(), { defaultPath: defaultName, filters: [{ name: "テキスト", extensions: ["txt"] }] });
    return r.canceled ? null : r.filePath ?? null;
  });
  ipcMain.handle("shell:openExternal", (_e, url: string) => {
    if (!/^https?:\/\//i.test(String(url))) throw new Error("http(s) 以外のURLは開けません");
    return shell.openExternal(url);
  });
  ipcMain.handle("shell:openPath", (_e, p: string) => shell.openPath(p));
  ipcMain.handle("shell:openApiGuide", () => shell.openPath(resourcePath("API Key Guide.pdf")));
  ipcMain.handle("app:iconPath", (_e, theme: "light" | "dark") =>
    resourcePath(theme === "dark" ? "GitHub_Lockup_White.ico" : "GitHub_Lockup_Black.ico"));

  // ── ファイル入出力 ─────────────────────────────────────
  ipcMain.handle("fs:readTextFile", (_e, p: string) => fs.readFileSync(p, "utf-8"));
  ipcMain.handle("fs:writeTextFile", (_e, p: string, content: string) => fs.writeFileSync(p, content, "utf-8"));
  ipcMain.handle("fs:removeFile", (_e, p: string) => { try { fs.unlinkSync(p); } catch { /* ignore */ } });

  // ── MCバージョン ───────────────────────────────────────
  ipcMain.handle("mc:fetchVersions", () => fetchMcVersions());

  // ── Mod/RP/Shader 読み込み ─────────────────────────────
  // jar の解析は同期処理のため、1件ごとにイベントループへ処理を譲り、読み込み中もウィンドウが固まらないようにする。
  ipcMain.handle("dir:load", async (_e, dir: string, ext: string): Promise<FileItem[]> => {
    if (ext !== ".jar" && ext !== ".zip") throw new Error("未対応の拡張子です");
    assertDir(dir, "有効なフォルダを指定してください");
    const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(ext)).sort();
    const items: FileItem[] = [];
    for (const fname of files) {
      const p = path.join(dir, fname);
      if (ext === ".jar") {
        const m = readJarMeta(p);
        items.push({ filename: m.filename, path: m.path, name: m.name, mod_id: m.mod_id, version: m.version, loader: m.loader });
      } else {
        // リソースパックの名前には Minecraft の装飾コード（§b, §l など）が含まれることがあり、
        // 表示が崩れるうえ検索にもヒットしなくなるため取り除く
        const raw = fname.replace(/\.[^.]+$/, "").replace(/§./g, "");
        items.push({ filename: fname, path: p, name: cleanName(raw), display_name: raw, mod_id: "", version: "", loader: "" });
      }
      await yieldToEventLoop();
    }
    items.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return items;
  });

  ipcMain.handle("dir:loadProfile", (_e, base: string) => {
    assertDir(base, "有効な起動構成フォルダを指定してください");
    const mapping: Record<string, string> = { mods: "mods_dir", resourcepacks: "rp_dir", shaderpacks: "shader_dir" };
    const found: Record<string, string> = {};
    for (const sub of Object.keys(mapping)) {
      const p = path.join(base, sub);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) found[mapping[sub]] = p;
    }
    return found;
  });

  ipcMain.handle("plugin:loadDir", async (_e, dir: string) => {
    assertDir(dir, "有効なpluginsフォルダを指定してください");
    const jars = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".jar")).sort();
    const items = [];
    for (const f of jars) {
      items.push(readPluginJarMeta(path.join(dir, f)));
      await yieldToEventLoop();
    }
    items.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return items;
  });

  // ── バージョン一覧取得（サイドパネル） ───────────────────
  ipcMain.handle("mod:versionOptions", (_e, item, mcVer: string, loader: string, mrType: string) =>
    fetchModVersionOptions(item, mcVer, loader, mrType));
  ipcMain.handle("plugin:versionOptions", (_e, name: string, loaders: string[] | undefined) =>
    fetchPluginVersionOptions(name, loaders));

  // ── 実行系（キャンセル可能） ────────────────────────────
  ipcMain.handle("run:cancel", () => {
    handle.cancelled = true;
    activeController?.abort();
  });

  ipcMain.handle("run:mod", (_e, tasks: ModTask[], opt: RunOptions) =>
    runJob(() => runModBatch(win(), handle, tasks, opt)));
  ipcMain.handle("run:search", (_e, items: SearchItem[], opt: SearchOptions) =>
    runJob(() => runSearchBatch(win(), handle, items, opt)));
  ipcMain.handle("run:plugin", (_e, plugins: PluginItem[], opt: PluginRunOptions) =>
    runJob(() => runPluginBatch(win(), handle, plugins, opt)));
  ipcMain.handle("run:psearch", (_e, items: SearchItem[], outDir: string, loaderName: string, concurrency: number) =>
    runJob(() => runPluginSearchBatch(win(), handle, items, outDir, loaderName, concurrency)));
  // ── 元に戻せる更新 ─────────────────────────────────────
  ipcMain.handle("undo:list", () => listUndoSessions());
  ipcMain.handle("undo:revert", (_e, id: string) => {
    if (busy) throw new Error("実行中は元に戻せません。完了するか中止してから操作してください");
    return revertUndoSession(id);
  });

  // ── Mod の健全性チェック（読み取り専用） ──────────────────
  ipcMain.handle("health:run", async (_e, dir: string, mcVer: string, loader: string) => {
    assertDir(dir, "チェックするフォルダが見つかりません");
    return runHealthCheck(dir, mcVer, loader);
  });

  // ── ドラッグ＆ドロップされたパスの種類を調べる ────────────
  ipcMain.handle("fs:pathType", (_e, p: string): "dir" | "file" | "none" => {
    try { return fs.statSync(p).isDirectory() ? "dir" : "file"; } catch { return "none"; }
  });

  ipcMain.handle("run:inspect", async (_e, folder: string) => {
    assertDir(folder, "有効なフォルダを指定してください");
    const jars = fs.readdirSync(folder).filter(f => f.toLowerCase().endsWith(".jar")).sort();
    if (!jars.length) throw new Error("JARファイルが見つかりませんでした");
    await runInspect(win(), folder, jars);
  });
}
