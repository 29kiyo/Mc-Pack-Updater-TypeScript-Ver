import * as fs from "fs";
import * as path from "path";
import { BrowserWindow } from "electron";
import {
  findDlInfo, mrGetDeps, mrBestFile, httpGetJson, findPlugin, createRequestCache, RequestCache, cachedGetVersions,
  cachedGetSlug, mrBulkLatestVersionsByHash, sha1File, mrFindProject, mrSearchPlugin, mrGetPluginVersions, LogCb,
  FindDlInfoResult,
} from "./api";
import { downloadFile } from "./download";
import { readJarMeta, readPluginJarMeta } from "./jar";
import { UndoSession, createUndoSession } from "./undo";
import { MODRINTH_API, MR_MOD, PLUGIN_LOADER_MAP, DL_BOTH, DL_CF_FIRST, DL_MR } from "../shared/constants";

export interface WorkerHandle {
  cancelled: boolean;
  /** 実行中のダウンロードを即座に中断するためのシグナル（run ごとに ipc.ts で作り直す） */
  signal?: AbortSignal;
}

// ── 結果（画面の「結果表」に渡す） ─────────────────────────
export interface ResultEntry {
  /** 画面側で「失敗を再試行」するときに、どの一覧の項目かを特定するためのキー */
  key: string;
  id: string;
  name: string;
  status: "ok" | "fail" | "latest";
  detail: string;
  from?: string;
  to?: string;
  /** ブラウザで開けるページ（手動ダウンロード・確認用） */
  url?: string;
}

// ── 並列処理プール ──────────────────────────────────────────
// 1件の例外でバッチ全体が止まらないよう、worker の失敗は onError で後始末する。
async function runPool<T>(
  items: T[], concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  onError: (item: T, e: unknown) => void,
): Promise<void> {
  const n = Math.max(1, Math.min(concurrency || 1, items.length || 1));
  let cursor = 0;
  const runners = Array.from({ length: n }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      try {
        await worker(items[i], i);
      } catch (e) {
        try { onError(items[i], e); } catch { /* ignore */ }
      }
    }
  });
  await Promise.all(runners);
}

/**
 * 並列実行では複数の項目のログが交互に混ざって読めなくなるため、同時実行数が2以上のときは
 * 1項目ぶんのログをためて、その項目の処理が終わった時点でまとめて出力する。
 */
function grouped<T>(
  concurrency: number, makeLog: (item: T) => LogCb, fn: (item: T, log: LogCb) => Promise<void>,
): (item: T) => Promise<void> {
  return async (item: T) => {
    const base = makeLog(item);
    if (concurrency <= 1) return fn(item, base);
    const lines: Array<[string, string | undefined]> = [];
    try {
      await fn(item, (msg, tag) => { lines.push([msg, tag]); });
    } finally {
      for (const [msg, tag] of lines) base(msg, tag);
    }
  };
}

function send(win: BrowserWindow, channel: string, payload: any) {
  if (!win.isDestroyed()) win.webContents.send(channel, payload);
}

function ts(): string {
  const d = new Date();
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** API が返すファイル名をそのままパスに使うと "..\\" などで保存先の外に書き込めてしまうため、ファイル名だけに絞る */
function safeName(fname: string): string {
  const base = path.basename(fname).replace(/[<>:"|?*\x00-\x1f]/g, "_").trim();
  return base && base !== "." && base !== ".." ? base : "download.jar";
}

const normId = (s: string) => s.toLowerCase().replace(/_/g, "-");

function emptyFind(hadError = false): FindDlInfoResult {
  return { dlUrl: null, dlFname: null, source: null, versionObj: null, hadError, newVersion: null, newLoaders: [], projectUrl: null, manualUrl: null };
}

function scanInstalledModIds(dir: string): Set<string> {
  const ids = new Set<string>();
  try {
    for (const fn of fs.readdirSync(dir)) {
      if (!fn.toLowerCase().endsWith(".jar")) continue;
      const m = readJarMeta(path.join(dir, fn));
      if (m.mod_id) ids.add(normId(m.mod_id));
    }
  } catch { /* ignore */ }
  return ids;
}

/** 削除する代わりに、元に戻せるよう退避する（記録がない場合のみ本当に削除する） */
function discardFile(undo: UndoSession | null, p: string) {
  if (undo) undo.trash(p);
  else fs.unlinkSync(p);
}

function removeOutdatedMod(dir: string, slug: string, keepFile: string, log: LogCb, undo: UndoSession | null) {
  try {
    for (const fn of fs.readdirSync(dir)) {
      if (!fn.toLowerCase().endsWith(".jar") || fn === keepFile) continue;
      const m = readJarMeta(path.join(dir, fn));
      if (m.mod_id && normId(m.mod_id) === normId(slug)) {
        try {
          discardFile(undo, path.join(dir, fn));
          log(`  バージョン不足のため差し替え: ${fn}`, "warn");
        } catch (e) {
          log(`  古いファイルを取り除けません: ${fn}（${errMsg(e)}）`, "warn");
        }
      }
    }
  } catch { /* ignore */ }
}

// ══════════════════════════════════════════════════════════════
// ダウンロード
// ══════════════════════════════════════════════════════════════
type DlResult = "ok" | "fail" | "cancel";
interface DlOutcome { status: DlResult; error?: string; }
interface DlCtx { win: BrowserWindow; handle: WorkerHandle; log: LogCb; undo: UndoSession | null; }

// 複数の項目が同じファイルに解決された場合（同名の別バージョン、重複ファイルなど）に、
// 同じ保存先へ同時にダウンロードして互いに壊し合わないよう、進行中のものを共有する。
const inFlight = new Map<string, Promise<DlOutcome>>();

async function doDownload(
  ctx: DlCtx, url: string, dest: string, name: string, source: string, oldPath: string | null, deleteOld: boolean,
): Promise<DlOutcome> {
  const key = path.resolve(dest).toLowerCase();
  let shared = inFlight.get(key);
  if (shared) {
    ctx.log(`  同じファイルを別の項目が取得中のため共有します: ${path.basename(dest)}`, "info");
  } else {
    const created = downloadOnce(ctx, url, dest, name, source);
    shared = created;
    inFlight.set(key, created);
    void created.finally(() => { if (inFlight.get(key) === created) inFlight.delete(key); });
  }
  const result = await shared;
  if (result.status === "ok" && deleteOld && oldPath && fs.existsSync(oldPath) && path.resolve(dest) !== path.resolve(oldPath)) {
    try {
      discardFile(ctx.undo, oldPath);
      ctx.log(`  旧ファイルを取り除きました: ${path.basename(oldPath)}${ctx.undo ? "（元に戻せます）" : ""}`, "warn");
    } catch (e) {
      ctx.log(`  旧ファイルを取り除けません: ${path.basename(oldPath)}（${errMsg(e)}）`, "warn");
    }
  }
  if (result.status === "ok") ctx.log("  ✓ 完了", "ok");
  return result;
}

async function downloadOnce(ctx: DlCtx, url: string, dest: string, name: string, source: string): Promise<DlOutcome> {
  const { win, handle, log, undo } = ctx;
  let stash: string | null = null;
  const existed = fs.existsSync(dest);
  try {
    log(`  ダウンロード中 [${source}]: ${path.basename(dest)}`);
    if (undo && existed) stash = undo.stash(dest); // 同名ファイルを上書きする場合に備えて内容を控えておく
    await downloadFile(url, dest, (p) => send(win, "status", `DL: ${name.slice(0, 18)} ${(p * 100).toFixed(0)}%`), handle.signal);
    if (undo) {
      if (stash) { undo.commitStash(dest, stash); stash = null; }
      else if (!existed) undo.recordAdded(dest);
    }
    return { status: "ok" };
  } catch (e) {
    if (stash && undo) undo.discardStash(stash);
    if (handle.cancelled) { log(`  中断: ${path.basename(dest)}`, "warn"); return { status: "cancel" }; }
    // 失敗時に消すのは中途半端な新規ファイルだけ（downloadFile 内で処理済み）。
    // 既存の旧ファイルは通信エラーのような一時的な失敗では絶対に消さない。
    log(`  ✗ ダウンロード失敗: ${errMsg(e)}`, "err");
    return { status: "fail", error: errMsg(e) };
  }
}

function logSummary(log: LogCb, label: string | null, entries: ResultEntry[]) {
  const ok = entries.filter(e => e.status === "ok");
  const latest = entries.filter(e => e.status === "latest");
  const fail = entries.filter(e => e.status === "fail");
  log(`\n${"═".repeat(40)}`, "info");
  if (label) log(`${label} 結果`, "info");
  log(`成功: ${ok.length} 件`, "ok");
  for (const e of ok) log(`   ✓ ${e.name}${e.to ? `  →  ${e.to}` : ""}`, "ok");
  if (latest.length) log(`変更なし（既に最新）: ${latest.length} 件`, "info");
  if (fail.length) {
    log(`失敗: ${fail.length} 件`, "err");
    for (const e of fail) log(`   ✗ ${e.name}  ${e.detail}`, "err");
  } else if (ok.length) {
    log("すべて完了しました", "ok");
  }
}

// ── 依存Modの取得（Mod一括更新 / Mod検索で共通） ─────────────────
interface DepOptions {
  versionObj: any; mcVer: string; loader: string; strict: boolean;
  destDir: string;
  /** strict 時に古い同名Modを差し替える対象フォルダ（バックアップモードでは null） */
  replaceDir: string | null;
  installed: Set<string>; done: Set<string>; cache: RequestCache; ctx: DlCtx;
  onAdded: (fileName: string, destPath: string) => void;
}

async function resolveDependencies(o: DepOptions): Promise<void> {
  const { ctx } = o;
  const log = ctx.log;
  for (const [depPid, depVid] of mrGetDeps(o.versionObj)) {
    if (ctx.handle.cancelled) return;
    if (o.done.has(depPid)) continue;
    o.done.add(depPid);
    log(`  依存Mod: ${depPid}`, "info");
    try {
      let slug = "";
      try { slug = await cachedGetSlug(o.cache, depPid); } catch { /* slug が分からなくても続行 */ }
      let du: string | null = null, df: string | null = null;
      if (o.strict && depVid) {
        log(`  指定バージョン: ${depVid}`, "info");
        [du, df] = mrBestFile(await httpGetJson(`${MODRINTH_API}/version/${depVid}`));
        if (du && df && o.replaceDir && slug) removeOutdatedMod(o.replaceDir, slug, safeName(df), log, ctx.undo);
      } else {
        // 別ファイル名で既に導入済みの依存Modをもう一度入れると「同じModが2つ」になり、
        // Minecraft が起動時にクラッシュする。mod_id が一致するものがあれば取得しない。
        if (slug && o.installed.has(normId(slug))) { log(`  導入済み: ${slug}`, "ok"); continue; }
        const vs = await cachedGetVersions(o.cache, depPid, o.mcVer, o.loader, MR_MOD);
        if (vs.length) [du, df] = mrBestFile(vs[0]);
      }
      if (!du || !df) { log("  依存Mod: 対応バージョンなし", "warn"); continue; }
      const fname = safeName(df);
      const dest = path.join(o.destDir, fname);
      if (fs.existsSync(dest)) { log(`  既存: ${fname}`, "ok"); continue; }
      const r = await doDownload(ctx, du, dest, fname, "Modrinth", null, false);
      if (r.status === "ok") {
        if (slug) o.installed.add(normId(slug));
        o.onAdded(fname, dest);
      }
    } catch (e) {
      log(`  依存エラー: ${errMsg(e)}`, "err");
    }
  }
}

// ══════════════════════════════════════════════════════════════
// 更新内容の事前確認（プレビュー）
//  「更新する」を押したあと、ダウンロードする前に最新版を問い合わせて、
//  変更後のバージョンとローダーを確認画面に出す。ここで解決した結果は、
//  実際の更新でそのまま使い回す（同じ問い合わせを2回しない）。
// ══════════════════════════════════════════════════════════════
const taskId = (key: string, filename: string) => `${key}|${filename}`;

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

const KIND_LABEL = { mod: "Mod", rp: "RP", shader: "Shader" } as const;

async function resolveModTasks(
  win: BrowserWindow, handle: WorkerHandle, tasks: ModTask[], opt: RunOptions, emitProgress: boolean,
): Promise<Map<string, FindDlInfoResult>> {
  const map = new Map<string, FindDlInfoResult>();
  const reqCache = createRequestCache();
  const logTo = (key: string): LogCb => (msg, tag = "") => send(win, "log", { key, msg, tag });

  // ── バルク事前解決 ──────────────────────────────────────────
  // ローカルに既存ファイルがある Mod タスクはハッシュで一括問い合わせできる。
  // 1回のAPI呼び出しで全Modを解決でき、後段の個別検索を丸ごと省略できる。
  const doMr = opt.mode === DL_BOTH || opt.mode === DL_CF_FIRST || opt.mode === DL_MR;
  const bulkVersionByFilename = new Map<string, any>();
  if (doMr && !handle.cancelled) {
    const hashToFilename = new Map<string, string>();
    const targets = tasks.filter(t => t.mrType === MR_MOD && !t.item._ver_override && t.item.path && fs.existsSync(t.item.path));
    // ハッシュ計算は読み込み待ちが中心なので、数件ずつ並行して行う
    for (let i = 0; i < targets.length; i += 8) {
      await Promise.all(targets.slice(i, i + 8).map(async (t) => {
        try { hashToFilename.set(await sha1File(t.item.path), t.item.filename); } catch { /* 個別検索にフォールバック */ }
      }));
    }
    if (hashToFilename.size) {
      logTo("mod")(`一括解決: ${hashToFilename.size} 件のModを1リクエストで問い合わせ中...`, "info");
      const bulk = await mrBulkLatestVersionsByHash(Array.from(hashToFilename.keys()), opt.loader, opt.mcVer);
      for (const [hash, filename] of hashToFilename) {
        const vo = bulk.get(hash);
        if (vo) bulkVersionByFilename.set(filename, vo);
      }
      logTo("mod")(`一括解決: ${bulkVersionByFilename.size}/${hashToFilename.size} 件が見つかりました（残りは個別検索）`, "ok");
    }
  }

  let started = 0, completed = 0;
  const finishOne = () => { if (emitProgress) { completed++; send(win, "progress", completed); } };

  await runPool(tasks, opt.concurrency, grouped(opt.concurrency, (t: ModTask) => logTo(t.key), async (task, log) => {
    if (handle.cancelled) return;
    const idx = started++;
    const { item, mrType, cfClass, key } = task;
    const name = item.name || item.filename;
    send(win, "status", `確認中 ${idx + 1}/${tasks.length}: [${KIND_LABEL[key]}] ${name.slice(0, 22)}`);
    log(`\n── ${name} ──`, "info");

    const bulkVo = bulkVersionByFilename.get(item.filename);
    const bulkFile = bulkVo ? mrBestFile(bulkVo) : null;
    let r: FindDlInfoResult;
    if (bulkVo && bulkFile?.[0] && bulkFile[1]) {
      r = {
        ...emptyFind(), dlUrl: bulkFile[0], dlFname: bulkFile[1], source: "Modrinth", versionObj: bulkVo,
        newVersion: bulkVo.version_number ?? null, newLoaders: Array.isArray(bulkVo.loaders) ? bulkVo.loaders : [],
        projectUrl: bulkVo.project_id ? `https://modrinth.com/project/${bulkVo.project_id}` : null,
      };
      log(`  ✓ Modrinth（一括解決）: ${bulkFile[1]}`, "ok");
    } else {
      r = await findDlInfo(name, item.mod_id ?? "", item.path, opt.mcVer, opt.loader, opt.mode, opt.cfKey, mrType, cfClass, log, item._ver_override ?? null, reqCache);
    }
    map.set(taskId(key, item.filename), r);
    finishOne();
  }), (task, e) => {
    map.set(taskId(task.key, task.item.filename), emptyFind(true));
    logTo(task.key)(`  ✗ 確認中にエラー: ${errMsg(e)}`, "err");
    finishOne();
  });
  return map;
}

const isSameFile = (r: { dlFname: string | null }, filename: string) =>
  !!r.dlFname && safeName(r.dlFname).toLowerCase() === filename.toLowerCase();

// ══════════════════════════════════════════════════════════════
// Mod / RP / Shader 一括アップデート
// ══════════════════════════════════════════════════════════════
export async function runModBatch(win: BrowserWindow, handle: WorkerHandle, tasks: ModTask[], opt: RunOptions) {
  const entries: ResultEntry[] = [];
  const doneDeps = new Set<string>();
  const reqCache = createRequestCache();
  const backupTs = ts();
  const backupSubdirs: Record<string, string> = {};
  const logTo = (key: string): LogCb => (msg, tag = "") => send(win, "log", { key, msg, tag });
  const sysLog = logTo("sys");
  const empty = () => ({ entries, cancelled: false, undoSessionId: null as string | null, modDir: null as string | null, backupOutDir: null as string | null });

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
      send(win, "fatal", "バックアップ出力先フォルダが設定されていないか存在しません。\n全体設定で有効なフォルダを指定してください。");
      return empty();
    }
    const label = opt.singleType ? `v${opt.mcVer}_${opt.singleType}_${backupTs}/` : `v${opt.mcVer}_${backupTs}/`;
    sysLog(`バックアップモード ON → ${label}`, "info");
  }

  // まず全項目の最新版を調べ、そのあとダウンロードする（進捗バーは調査 → ダウンロードの順に2回進む）
  const resolved = await resolveModTasks(win, handle, tasks, opt, true);
  send(win, "progress", 0);
  if (handle.cancelled) { sysLog("ユーザーによって中止されました", "warn"); return { ...empty(), cancelled: true }; }

  // バックアップモード以外は、削除・置換・追加をすべて記録して「元に戻せる」ようにする
  const kinds = Array.from(new Set(tasks.map(t => KIND_LABEL[t.key]))).join("・");
  const undo = opt.backupMode ? null : createUndoSession(`${kinds} の更新（Minecraft ${opt.mcVer} / ${opt.loader}）`);

  // 導入済みModの mod_id（依存Modの二重導入を防ぐために使う）
  const installedModIds = new Set<string>();
  if (opt.autoDeps) {
    for (const t of tasks) if (t.mrType === MR_MOD && t.item.mod_id) installedModIds.add(normId(t.item.mod_id));
    if (!opt.backupMode) {
      for (const dir of new Set(tasks.filter(t => t.mrType === MR_MOD).map(t => t.outDir))) {
        for (const id of scanInstalledModIds(dir)) installedModIds.add(id);
      }
    }
  }

  let completed = 0, started = 0;
  const finishOne = () => { completed++; send(win, "progress", completed); };

  try {
    await runPool(tasks, opt.concurrency, grouped(opt.concurrency, (t: ModTask) => logTo(t.key), async (task, log) => {
      if (handle.cancelled) return;
      const myIdx = started++;
      const { item, outDir, mrType, key } = task;
      const name = item.name || item.filename;
      const r = resolved.get(taskId(key, item.filename)) ?? emptyFind(true);
      send(win, "status", `${myIdx + 1}/${tasks.length}: [${KIND_LABEL[key]}] ${name.slice(0, 22)}`);
      log(`\n── ${name} ──`, "info");
      const from = item.version || undefined;
      const ctx: DlCtx = { win, handle, log, undo };

      if (r.dlUrl && r.dlFname) {
        // 既に同じファイルが入っている場合は何もしない（再ダウンロードしない）
        if (!opt.backupMode && isSameFile(r, item.filename)) {
          log("  既に最新のため変更しません", "ok");
          entries.push({ key, id: item.filename, name, status: "latest", detail: "既に最新です", from, to: r.newVersion ?? undefined, url: r.projectUrl ?? undefined });
          finishOne();
          return;
        }
        const actualDir = resolveOutDir(key, outDir);
        const dest = path.join(actualDir, safeName(r.dlFname));
        const doDelOld = (mrType === MR_MOD ? opt.deleteOld : false) && !opt.backupMode;
        const oldPath = opt.backupMode ? null : item.path;
        const dl = await doDownload(ctx, r.dlUrl, dest, name, r.source ?? "?", oldPath, doDelOld);
        if (dl.status === "cancel") return;
        if (dl.status === "ok") {
          const to = r.newVersion ?? safeName(r.dlFname);
          entries.push({ key, id: item.filename, name, status: "ok", detail: `${from ?? "—"} → ${to}（${r.source}）`, from, to, url: r.projectUrl ?? undefined });
          if (mrType === MR_MOD && opt.autoDeps && r.versionObj) {
            await resolveDependencies({
              versionObj: r.versionObj, mcVer: opt.mcVer, loader: opt.loader, strict: opt.strictDeps,
              destDir: actualDir, replaceDir: opt.backupMode ? null : outDir,
              installed: installedModIds, done: doneDeps, cache: reqCache, ctx,
              onAdded: (fname, dpath) => {
                send(win, "add-item", { key, item: { filename: fname, path: dpath, name: fname, mod_id: "", version: "", loader: "" } });
                entries.push({ key, id: `dep:${fname}`, name: `[依存] ${fname}`, status: "ok", detail: "前提Modとして追加しました" });
              },
            });
          }
        } else {
          entries.push({ key, id: item.filename, name, status: "fail", detail: `ダウンロード失敗: ${dl.error ?? "不明なエラー"}`, from, url: r.projectUrl ?? undefined });
        }
      } else if (r.manualUrl) {
        log("  ✗ スキップ（外部ツールからのダウンロードが許可されていません）", "err");
        entries.push({ key, id: item.filename, name, status: "fail", detail: "CurseForge の配布設定により自動ダウンロードできません。ページから手動でダウンロードしてください", from, url: r.manualUrl });
      } else {
        let detail: string;
        if (r.hadError) {
          // 通信エラー等で「対応版がない」と断定できない場合は、既存ファイルを絶対に削除しない
          log("  ✗ スキップ（通信エラーのため判定できませんでした。既存ファイルはそのまま残します）", "err");
          detail = "通信エラーのため判定できませんでした（ファイルは変更していません）";
        } else {
          log("  ✗ スキップ（対応バージョンなし）", "err");
          detail = `Minecraft ${opt.mcVer} に対応するバージョンが見つかりません`;
          if (opt.deleteFailed && !opt.backupMode && mrType === MR_MOD && item.path && fs.existsSync(item.path)) {
            try {
              discardFile(undo, item.path);
              log(`  対応版がないため取り除きました: ${item.filename}（元に戻せます）`, "warn");
              detail += "（取り除きました。「更新を元に戻す」で復元できます）";
            } catch (e) { log(`  取り除けません: ${item.filename}（${errMsg(e)}）`, "warn"); }
          }
        }
        entries.push({ key, id: item.filename, name, status: "fail", detail, from, url: r.projectUrl ?? undefined });
      }
      finishOne();
    }), (task, e) => {
      const name = task.item.name || task.item.filename;
      entries.push({ key: task.key, id: task.item.filename, name, status: "fail", detail: `予期しないエラー: ${errMsg(e)}` });
      logTo(task.key)(`  ✗ 予期しないエラー: ${errMsg(e)}`, "err");
      finishOne();
    });
  } finally {
    undo?.finish();
  }
  if (handle.cancelled) sysLog("ユーザーによって中止されました", "warn");

  for (const key of ["mod", "rp", "shader"] as const) {
    const es = entries.filter(e => e.key === key);
    if (es.length) logSummary(logTo(key), { mod: "Mod", rp: "ResourcePack", shader: "Shader" }[key], es);
  }
  if (undo && undo.changeCount > 0) sysLog("この更新は「更新を元に戻す」から取り消せます", "info");
  const modTask = tasks.find(t => t.key === "mod");
  const modDir = modTask ? (opt.backupMode ? backupSubdirs.mod ?? null : modTask.outDir) : null;
  const firstBackup = Object.values(backupSubdirs)[0];
  const backupOutDir = opt.backupMode && firstBackup ? (opt.singleType ? firstBackup : path.dirname(firstBackup)) : null;
  return { entries, cancelled: handle.cancelled, undoSessionId: undo && undo.changeCount > 0 ? undo.id : null, modDir, backupOutDir };
}

// ══════════════════════════════════════════════════════════════
// Mod検索タブ ダウンロード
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
  const entries: ResultEntry[] = [];
  const log: LogCb = (msg, tag = "") => send(win, "search-log", { msg, tag });
  const setStatus = (iid: string, status: string) => send(win, "search-item-status", { iid, status });
  const installed = opt.autoDeps && opt.mrType === MR_MOD ? scanInstalledModIds(opt.outDir) : new Set<string>();
  const undo = createUndoSession(`名前で検索してダウンロード（Minecraft ${opt.mcVer}）`);

  let completed = 0, started = 0;
  const finishOne = () => { completed++; send(win, "progress", completed); };

  try {
    await runPool(items, opt.concurrency, grouped(opt.concurrency, (_i: SearchItem) => log, async (item, log) => {
      if (handle.cancelled) return;
      const myIdx = started++;
      setStatus(item.iid, "検索中...");
      send(win, "status", `${myIdx + 1}/${items.length}: ${item.name.slice(0, 24)}`);
      log(`\n── ${item.name} ──`, "info");

      const r = await findDlInfo(item.name, "", undefined, opt.mcVer, opt.loader, opt.mode, opt.cfKey, opt.mrType, opt.cfClass, log, item.ver_override ?? null, reqCache);
      if (handle.cancelled) { setStatus(item.iid, "中止"); return; }
      const ctx: DlCtx = { win, handle, log, undo };

      if (r.dlUrl && r.dlFname) {
        const dest = path.join(opt.outDir, safeName(r.dlFname));
        const dl = await doDownload(ctx, r.dlUrl, dest, item.name, r.source ?? "?", null, false);
        if (dl.status === "cancel") { setStatus(item.iid, "中止"); return; }
        if (dl.status === "ok") {
          setStatus(item.iid, "完了");
          const to = r.newVersion ?? safeName(r.dlFname);
          entries.push({ key: "search", id: item.iid, name: item.name, status: "ok", detail: `${to}（${r.source}）`, to, url: r.projectUrl ?? undefined });
          if (opt.autoDeps && opt.mrType === MR_MOD && r.versionObj) {
            await resolveDependencies({
              versionObj: r.versionObj, mcVer: opt.mcVer, loader: opt.loader, strict: opt.strictDeps,
              destDir: opt.outDir, replaceDir: null,
              installed, done: doneDeps, cache: reqCache, ctx,
              onAdded: (fname) => entries.push({ key: "search", id: `dep:${fname}`, name: `[依存] ${fname}`, status: "ok", detail: "前提Modとして追加しました" }),
            });
          }
        } else {
          setStatus(item.iid, "失敗");
          entries.push({ key: "search", id: item.iid, name: item.name, status: "fail", detail: `ダウンロード失敗: ${dl.error ?? "不明なエラー"}`, url: r.projectUrl ?? undefined });
        }
      } else if (r.manualUrl) {
        setStatus(item.iid, "手動DLが必要");
        entries.push({ key: "search", id: item.iid, name: item.name, status: "fail", detail: "CurseForge の配布設定により自動ダウンロードできません。ページから手動でダウンロードしてください", url: r.manualUrl });
      } else {
        setStatus(item.iid, r.hadError ? "通信エラー" : "見つからず");
        entries.push({
          key: "search", id: item.iid, name: item.name, status: "fail", url: r.projectUrl ?? undefined,
          detail: r.hadError ? "通信エラーのため取得できませんでした" : `Minecraft ${opt.mcVer} に対応するものが見つかりません`,
        });
      }
      finishOne();
    }), (item, e) => {
      setStatus(item.iid, "失敗");
      entries.push({ key: "search", id: item.iid, name: item.name, status: "fail", detail: `予期しないエラー: ${errMsg(e)}` });
      log(`  ✗ 予期しないエラー: ${errMsg(e)}`, "err");
      finishOne();
    });
  } finally {
    undo.finish();
  }
  if (handle.cancelled) log("中止されました", "warn");
  logSummary(log, null, entries);
  return { entries, cancelled: handle.cancelled, undoSessionId: undo.changeCount > 0 ? undo.id : null, modDir: opt.mrType === MR_MOD ? opt.outDir : null };
}

// ══════════════════════════════════════════════════════════════
// プラグイン一括アップデート
// ══════════════════════════════════════════════════════════════
export interface PluginItem {
  filename: string; path: string; name: string; version?: string; depend: string[]; ver_override?: string | null;
}
export interface PluginRunOptions {
  outDir: string; loaderName: string; deleteOld: boolean; deleteFailed: boolean; autoDeps: boolean;
  backupMode: boolean; backupDir: string; existingNames: string[]; concurrency: number;
}

async function resolvePlugins(win: BrowserWindow, handle: WorkerHandle, plugins: PluginItem[], opt: PluginRunOptions, emitProgress: boolean) {
  const loaders = PLUGIN_LOADER_MAP[opt.loaderName];
  const map = new Map<string, any>();
  const log: LogCb = (msg, tag = "") => send(win, "plugin-log", { msg, tag });
  let started = 0, completed = 0;
  await runPool(plugins, opt.concurrency, grouped(opt.concurrency, (_p: PluginItem) => log, async (plugin, log) => {
    if (handle.cancelled) return;
    const idx = started++;
    const name = plugin.name || plugin.filename;
    send(win, "status", `確認中 ${idx + 1}/${plugins.length}: ${name.slice(0, 24)}`);
    log(`\n── ${name} ──`, "info");
    map.set(taskId("plugin", plugin.filename), await findPlugin(name, log, plugin.ver_override ?? null, loaders));
    if (emitProgress) { completed++; send(win, "progress", completed); }
  }), (plugin, e) => {
    map.set(taskId("plugin", plugin.filename), { dlUrl: null, dlFname: null, pid: null, hadError: true, newVersion: null, newLoaders: [], projectUrl: null });
    log(`  ✗ 確認中にエラー: ${errMsg(e)}`, "err");
    if (emitProgress) { completed++; send(win, "progress", completed); }
  });
  return map;
}

export async function runPluginBatch(win: BrowserWindow, handle: WorkerHandle, plugins: PluginItem[], opt: PluginRunOptions) {
  const loaders = PLUGIN_LOADER_MAP[opt.loaderName];
  const doneDeps = new Set<string>();
  const entries: ResultEntry[] = [];
  const backupTs = ts();
  const log: LogCb = (msg, tag = "") => send(win, "plugin-log", { msg, tag });
  let backupDir: string | null = null;
  const backupOutDir = (): string | null => backupDir;

  if (opt.backupMode) {
    if (!opt.backupDir || !fs.existsSync(opt.backupDir) || !fs.statSync(opt.backupDir).isDirectory()) {
      send(win, "fatal", "バックアップ出力先フォルダが設定されていないか存在しません。\n全体設定で有効なフォルダを指定してください。");
      return { entries, cancelled: false, undoSessionId: null as string | null, backupOutDir: null as string | null };
    }
    backupDir = path.join(opt.backupDir, `plugin_${ts()}`);
    fs.mkdirSync(backupDir, { recursive: true });
    log(`バックアップモード ON → plugin_${backupTs}`, "info");
  }
  const resolveOut = () => (opt.backupMode ? backupDir! : opt.outDir);

  const resolved = await resolvePlugins(win, handle, plugins, opt, true);
  send(win, "progress", 0);
  if (handle.cancelled) { log("中止されました", "warn"); return { entries, cancelled: true, undoSessionId: null as string | null, backupOutDir: backupOutDir() }; }

  const undo = opt.backupMode ? null : createUndoSession("プラグインの更新");
  let completed = 0, started = 0;
  const finishOne = () => { completed++; send(win, "progress", completed); };

  try {
    await runPool(plugins, opt.concurrency, grouped(opt.concurrency, (_p: PluginItem) => log, async (plugin, log) => {
      if (handle.cancelled) return;
      const myIdx = started++;
      const name = plugin.name || plugin.filename;
      const r = resolved.get(taskId("plugin", plugin.filename)) ?? { dlUrl: null, dlFname: null, hadError: true, newVersion: null, projectUrl: null };
      send(win, "status", `${myIdx + 1}/${plugins.length}: ${name.slice(0, 24)}`);
      log(`\n── ${name} ──`, "info");
      const from = plugin.version || undefined;
      const ctx: DlCtx = { win, handle, log, undo };

      if (r.dlUrl && r.dlFname) {
        if (!opt.backupMode && isSameFile(r, plugin.filename)) {
          log("  既に最新のため変更しません", "ok");
          entries.push({ key: "plugin", id: plugin.filename, name, status: "latest", detail: "既に最新です", from, to: r.newVersion ?? undefined, url: r.projectUrl ?? undefined });
          finishOne();
          return;
        }
        const actualDir = resolveOut();
        const dest = path.join(actualDir, safeName(r.dlFname));
        const doDelOld = opt.deleteOld && !opt.backupMode;
        const oldPath = opt.backupMode ? null : plugin.path;
        const dl = await doDownload(ctx, r.dlUrl, dest, name, "Modrinth", oldPath, doDelOld);
        if (dl.status === "cancel") return;
        if (dl.status === "ok") {
          const to = r.newVersion ?? safeName(r.dlFname);
          entries.push({ key: "plugin", id: plugin.filename, name, status: "ok", detail: `${from ?? "—"} → ${to}`, from, to, url: r.projectUrl ?? undefined });
          if (opt.autoDeps) {
            for (const depName of plugin.depend || []) {
              if (handle.cancelled) break;
              if (!depName || doneDeps.has(depName)) continue;
              doneDeps.add(depName);
              if (opt.existingNames.some(n => n.toLowerCase() === depName.toLowerCase())) {
                log(`  前提プラグイン導入済み: ${depName}`, "ok");
                continue;
              }
              log(`  前提プラグイン取得: ${depName}`, "info");
              const dr = await findPlugin(depName, log, null, loaders);
              if (dr.dlUrl && dr.dlFname) {
                const ddest = path.join(actualDir, safeName(dr.dlFname));
                if (fs.existsSync(ddest)) { log(`  既存: ${path.basename(ddest)}`, "ok"); continue; }
                const d2 = await doDownload(ctx, dr.dlUrl, ddest, depName, "Modrinth", null, false);
                if (d2.status === "ok") entries.push({ key: "plugin", id: `dep:${depName}`, name: `[前提] ${depName}`, status: "ok", detail: "前提プラグインとして追加しました", url: dr.projectUrl ?? undefined });
              }
            }
          }
        } else {
          entries.push({ key: "plugin", id: plugin.filename, name, status: "fail", detail: `ダウンロード失敗: ${dl.error ?? "不明なエラー"}`, from, url: r.projectUrl ?? undefined });
        }
      } else {
        let detail: string;
        if (r.hadError) {
          log("  ✗ スキップ（通信エラーのため判定できませんでした。既存ファイルはそのまま残します）", "err");
          detail = "通信エラーのため判定できませんでした（ファイルは変更していません）";
        } else {
          log("  ✗ スキップ（対応バージョンなし）", "err");
          detail = "対応するバージョンが見つかりません";
          if (opt.deleteFailed && !opt.backupMode && plugin.path && fs.existsSync(plugin.path)) {
            try { discardFile(undo, plugin.path); log("  対応版がないため取り除きました（元に戻せます）", "warn"); detail += "（取り除きました。「更新を元に戻す」で復元できます）"; }
            catch (e) { log(`  取り除けません（${errMsg(e)}）`, "warn"); }
          }
        }
        entries.push({ key: "plugin", id: plugin.filename, name, status: "fail", detail, from, url: r.projectUrl ?? undefined });
      }
      finishOne();
    }), (plugin, e) => {
      entries.push({ key: "plugin", id: plugin.filename, name: plugin.name || plugin.filename, status: "fail", detail: `予期しないエラー: ${errMsg(e)}` });
      log(`  ✗ 予期しないエラー: ${errMsg(e)}`, "err");
      finishOne();
    });
  } finally {
    undo?.finish();
  }
  if (handle.cancelled) log("中止されました", "warn");
  logSummary(log, null, entries);
  return { entries, cancelled: handle.cancelled, undoSessionId: undo && undo.changeCount > 0 ? undo.id : null, backupOutDir: backupOutDir() };
}

// ══════════════════════════════════════════════════════════════
// プラグイン検索タブ ダウンロード
// ══════════════════════════════════════════════════════════════
export async function runPluginSearchBatch(win: BrowserWindow, handle: WorkerHandle, items: SearchItem[], outDir: string, loaderName: string, concurrency: number) {
  const loaders = PLUGIN_LOADER_MAP[loaderName];
  const entries: ResultEntry[] = [];
  const log: LogCb = (msg, tag = "") => send(win, "psearch-log", { msg, tag });
  const undo = createUndoSession("プラグインを名前で検索してダウンロード");

  let completed = 0, started = 0;
  const finishOne = () => { completed++; send(win, "progress", completed); };

  try {
    await runPool(items, concurrency, grouped(concurrency, (_i: SearchItem) => log, async (item, log) => {
      if (handle.cancelled) return;
      const myIdx = started++;
      send(win, "status", `${myIdx + 1}/${items.length}: ${item.name.slice(0, 24)}`);
      log(`\n── ${item.name} ──`, "info");

      const r = await findPlugin(item.name, log, item.ver_override ?? null, loaders);
      if (handle.cancelled) return;
      if (r.dlUrl && r.dlFname) {
        const dest = path.join(outDir, safeName(r.dlFname));
        const dl = await doDownload({ win, handle, log, undo }, r.dlUrl, dest, item.name, loaderName, null, false);
        if (dl.status === "cancel") return;
        if (dl.status === "ok") {
          const to = r.newVersion ?? safeName(r.dlFname);
          entries.push({ key: "psearch", id: item.iid, name: item.name, status: "ok", detail: to, to, url: r.projectUrl ?? undefined });
        } else {
          entries.push({ key: "psearch", id: item.iid, name: item.name, status: "fail", detail: `ダウンロード失敗: ${dl.error ?? "不明なエラー"}`, url: r.projectUrl ?? undefined });
        }
      } else {
        entries.push({
          key: "psearch", id: item.iid, name: item.name, status: "fail", url: r.projectUrl ?? undefined,
          detail: r.hadError ? "通信エラーのため取得できませんでした" : "対応するプラグインが見つかりません",
        });
      }
      finishOne();
    }), (item, e) => {
      entries.push({ key: "psearch", id: item.iid, name: item.name, status: "fail", detail: `予期しないエラー: ${errMsg(e)}` });
      log(`  ✗ 予期しないエラー: ${errMsg(e)}`, "err");
      finishOne();
    });
  } finally {
    undo.finish();
  }
  if (handle.cancelled) log("中止されました", "warn");
  logSummary(log, null, entries);
  return { entries, cancelled: handle.cancelled, undoSessionId: undo.changeCount > 0 ? undo.id : null };
}

// ══════════════════════════════════════════════════════════════
// プラグイン Loader 検査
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
    // 大量のjarを同期的に読み続けるとウィンドウ全体が固まるため、1件ごとに処理を譲る
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  send(win, "inspect-done", null);
}

// ══════════════════════════════════════════════════════════════
// バージョン一覧取得（FileListPanel「バージョン取得」用）
// 通信エラーは例外として呼び出し側へ伝える（「バージョンなし」と区別するため）
// ══════════════════════════════════════════════════════════════
export async function fetchModVersionOptions(item: { name: string; mod_id?: string; path?: string }, mcVer: string, loader: string, mrType: string) {
  const sha1 = item.path && fs.existsSync(item.path) ? await sha1File(item.path) : null;
  const match = await mrFindProject(sha1, item.mod_id ?? "", item.name, mrType, !!item.path);
  if (!match) return [];
  const pid = match.pid;
  const p = new URLSearchParams({ game_versions: JSON.stringify([mcVer]) });
  if (mrType === MR_MOD) p.set("loaders", JSON.stringify([loader]));
  const versions = await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${p}`);
  return versions.map((v: any) => ({
    label: `${v.version_number ?? "?"}  [${(v.game_versions ?? ["?"]).slice(-1)[0]}]`,
    id: v.id,
  }));
}

export async function fetchPluginVersionOptions(name: string, loaders?: string[]) {
  const pid = await mrSearchPlugin(name);
  if (!pid) return [];
  const versions = await mrGetPluginVersions(pid, loaders);
  return versions.map((v: any) => ({
    label: `${v.version_number ?? "?"}  [${(v.loaders ?? ["?"])[0] ?? "?"}]`,
    id: v.id,
  }));
}
