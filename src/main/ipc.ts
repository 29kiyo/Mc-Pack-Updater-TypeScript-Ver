import { ipcMain, BrowserWindow, dialog, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { loadConfig, saveConfig } from "./config";
import { readJarMeta, readPluginJarMeta } from "./jar";
import { cleanName } from "./api";
import { fetchMcVersions } from "./api";
import {
  runModBatch, runSearchBatch, runPluginBatch, runInspect, runPluginSearchBatch,
  fetchModVersionOptions, fetchPluginVersionOptions,
  ModTask, RunOptions, SearchItem, SearchOptions, PluginItem, PluginRunOptions, WorkerHandle,
} from "./workers";
import { AppConfig, FileItem } from "../shared/constants";

// 現在実行中のジョブに対する共有キャンセルハンドル（Python版の _cancel_flag と同等の役割）
const handle: WorkerHandle = { cancelled: false };

export function registerIpcHandlers(win: BrowserWindow, resourcePath: (...s: string[]) => string) {
  // ── 設定 ──────────────────────────────────────────────
  ipcMain.handle("config:load", () => loadConfig());
  ipcMain.handle("config:save", (_e, data: AppConfig) => saveConfig(data));

  // ── ダイアログ / シェル ────────────────────────────────
  ipcMain.handle("dialog:chooseFolder", async () => {
    const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:chooseFile", async (_e, filters: Electron.FileFilter[]) => {
    const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("dialog:saveFile", async (_e, defaultName: string) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters: [{ name: "テキスト", extensions: ["txt"] }] });
    return r.canceled ? null : r.filePath ?? null;
  });
  ipcMain.handle("shell:openExternal", (_e, url: string) => shell.openExternal(url));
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
  ipcMain.handle("dir:load", (_e, dir: string, ext: string): FileItem[] => {
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error("有効なフォルダを指定してください");
    const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(ext)).sort();
    if (!files.length) throw new Error(`${ext}ファイルが見つかりませんでした`);
    const items: FileItem[] = files.map(fname => {
      const p = path.join(dir, fname);
      if (ext === ".jar") {
        const m = readJarMeta(p);
        return { filename: m.filename, path: m.path, name: m.name, mod_id: m.mod_id, version: m.version, loader: m.loader };
      }
      const raw = fname.replace(/\.[^.]+$/, "");
      return { filename: fname, path: p, name: cleanName(raw), display_name: raw, mod_id: "", version: "", loader: "" };
    });
    items.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return items;
  });

  ipcMain.handle("dir:loadProfile", (_e, base: string) => {
    if (!base || !fs.existsSync(base) || !fs.statSync(base).isDirectory()) throw new Error("有効な起動構成フォルダを指定してください");
    const mapping: Record<string, string> = { mods: "mods_dir", resourcepacks: "rp_dir", shaderpacks: "shader_dir" };
    const found: Record<string, string> = {};
    for (const sub of Object.keys(mapping)) {
      const p = path.join(base, sub);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) found[mapping[sub]] = p;
    }
    return found;
  });

  ipcMain.handle("plugin:loadDir", (_e, dir: string) => {
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error("有効なpluginsフォルダを指定してください");
    const jars = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".jar")).sort();
    if (!jars.length) throw new Error("JARファイルが見つかりませんでした");
    const items = jars.map(f => readPluginJarMeta(path.join(dir, f)));
    items.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return items;
  });

  // ── バージョン一覧取得（サイドパネル） ───────────────────
  ipcMain.handle("mod:versionOptions", (_e, item, mcVer: string, loader: string, mrType: string) =>
    fetchModVersionOptions(item, mcVer, loader, mrType));
  ipcMain.handle("plugin:versionOptions", (_e, name: string, loaders: string[] | undefined) =>
    fetchPluginVersionOptions(name, loaders));

  // ── 実行系（キャンセル可能） ────────────────────────────
  ipcMain.handle("run:cancel", () => { handle.cancelled = true; });

  ipcMain.handle("run:mod", async (_e, tasks: ModTask[], opt: RunOptions) => {
    handle.cancelled = false;
    return runModBatch(win, handle, tasks, opt);
  });
  ipcMain.handle("run:search", async (_e, items: SearchItem[], opt: SearchOptions) => {
    handle.cancelled = false;
    return runSearchBatch(win, handle, items, opt);
  });
  ipcMain.handle("run:plugin", async (_e, plugins: PluginItem[], opt: PluginRunOptions) => {
    handle.cancelled = false;
    return runPluginBatch(win, handle, plugins, opt);
  });
  ipcMain.handle("run:psearch", async (_e, items: SearchItem[], outDir: string, loaderName: string, concurrency: number) => {
    handle.cancelled = false;
    return runPluginSearchBatch(win, handle, items, outDir, loaderName, concurrency);
  });
  ipcMain.handle("run:inspect", async (_e, folder: string) => {
    if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error("有効なフォルダを指定してください");
    const jars = fs.readdirSync(folder).filter(f => f.toLowerCase().endsWith(".jar")).sort();
    if (!jars.length) throw new Error("JARファイルが見つかりませんでした");
    await runInspect(win, folder, jars);
  });
}
