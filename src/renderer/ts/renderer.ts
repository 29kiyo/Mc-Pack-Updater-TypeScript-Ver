import "./apiTypes";
import { initTabbar, selectTab, registerLogBox, appendLog, clearLog, setStatus, setProgress, setCancelEnabled, showToast, notify, alertInfo, alertError } from "./ui";
import { FileListPanel, FLItem } from "./filelist";
import { showTargetConfirm, showResultDialog, showUndoPicker, setDropOverlay } from "./dialogs";
import type { TargetFact } from "./dialogs";
import type { HealthReport, ResultEntry, RunResult } from "./types";

// ══════════════════════════════════════════════════════════════
// 定数（shared/constants.ts と同一の値。renderer は main と別バンドルのため複製）
// ══════════════════════════════════════════════════════════════
const MC_VERSIONS_FALLBACK = [
  "1.21.4", "1.21.3", "1.21.1", "1.21", "1.20.6", "1.20.4", "1.20.2", "1.20.1", "1.20",
  "1.19.4", "1.19.3", "1.19.2", "1.19.1", "1.19", "1.18.2", "1.18.1", "1.18",
  "1.17.1", "1.17", "1.16.5", "1.16.4", "1.16.3", "1.16.2", "1.16.1", "1.15.2", "1.12.2",
];
const DL_BOTH = "両方（Modrinth優先）";
const DL_CF_FIRST = "両方（CurseForge優先）";
const DL_MR = "Modrinthのみ";
const DL_CF = "CurseForgeのみ";
const DL_MODES = [DL_BOTH, DL_CF_FIRST, DL_MR, DL_CF];
const CF_MOD = 6, CF_RP = 12, CF_SHADE = 6552;
const MR_MOD = "mod", MR_RP = "resourcepack", MR_SHADE = "shader";
const PLUGIN_LOADER_NAMES = [
  "すべて（自動）", "Plugin Loader（すべて）", "プロキシ（すべて）",
  "Spigot / Bukkit", "Paper / Purpur", "Spigot / Paper",
  "Bukkit", "Folia", "Paper", "Purpur", "Spigot", "Sponge",
  "BungeeCord", "Velocity", "Waterfall",
];
const PLUGIN_LOADER_MAP: Record<string, string[]> = {
  "すべて（自動）": ["spigot", "bukkit", "paper", "purpur", "sponge", "bungeecord", "bungee", "waterfall", "velocity"],
  "Plugin Loader（すべて）": ["spigot", "bukkit", "paper", "purpur", "folia", "sponge"],
  "プロキシ（すべて）": ["bungeecord", "bungee", "waterfall", "velocity"],
  "Spigot / Bukkit": ["spigot", "bukkit"], "Paper / Purpur": ["paper", "purpur"], "Spigot / Paper": ["spigot", "paper"],
  Bukkit: ["bukkit"], Folia: ["folia"], Paper: ["paper"], Purpur: ["purpur"], Spigot: ["spigot"], Sponge: ["sponge"],
  BungeeCord: ["bungeecord", "bungee", "waterfall"], Velocity: ["velocity"], Waterfall: ["waterfall", "bungeecord"],
};

let cfg: any = {};
let allVersions = MC_VERSIONS_FALLBACK.slice();
let running = false;
let fatalShown = false;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const inp = (id: string) => $<HTMLInputElement>(id);
const sel = (id: string) => $<HTMLSelectElement>(id);
const val = (id: string) => inp(id).value.trim();
const checked = (id: string) => inp(id).checked;
const numVal = (id: string, def: number, min: number, max: number) => {
  const n = Number(inp(id).value);
  return Number.isFinite(n) && inp(id).value !== "" ? Math.max(min, Math.min(max, Math.round(n))) : def;
};

/** IPC 経由のエラーメッセージから "Error invoking remote method ..." の接頭辞を取り除く */
function cleanErr(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

// ══════════════════════════════════════════════════════════════
// 設定項目 ⇔ 入力欄の対応表（読み込み・保存を1か所で管理する）
// ══════════════════════════════════════════════════════════════
type FieldKind = "text" | "bool" | "num";
const FIELDS: Array<[id: string, key: string, kind: FieldKind, def: any]> = [
  ["profile-dir", "profile_dir", "text", ""],
  ["mods-dir", "mods_dir", "text", ""],
  ["rp-dir", "rp_dir", "text", ""],
  ["shader-dir", "shader_dir", "text", ""],
  ["target-version", "target_version", "text", "1.21.4"],
  ["target-loader", "target_loader", "text", "fabric"],
  ["cf-api-key", "cf_api_key", "text", ""],
  ["dl-mode", "dl_mode", "text", DL_BOTH],
  ["opt-delete-old", "delete_old", "bool", false],
  ["opt-delete-failed", "delete_failed", "bool", false],
  ["opt-auto-deps", "auto_deps", "bool", true],
  ["opt-strict-deps", "strict_deps", "bool", false],
  ["search-dl-dir", "search_dl_dir", "text", ""],
  ["search-version", "search_version", "text", "1.21.4"],
  ["search-loader", "search_loader", "text", "fabric"],
  ["search-dl-mode", "search_dl_mode", "text", DL_BOTH],
  ["search-auto-deps", "search_auto_deps", "bool", true],
  ["search-strict-deps", "search_strict_deps", "bool", false],
  ["plugins-dir", "plugins_dir", "text", ""],
  ["plugin-delete-old", "plugin_delete_old", "bool", false],
  ["plugin-delete-failed", "plugin_delete_failed", "bool", false],
  ["plugin-auto-deps", "plugin_auto_deps", "bool", true],
  ["plugin-loader", "plugin_loader", "text", "すべて（自動）"],
  ["psearch-dl-dir", "psearch_dl_dir", "text", ""],
  ["psearch-loader", "psearch_loader", "text", ""],
  ["auto-switch-tab", "auto_switch_tab", "bool", true],
  ["toast-enabled", "toast_enabled", "bool", true],
  ["toast-duration", "toast_duration", "num", 3],
  ["concurrency", "concurrency", "num", 3],
  ["backup-mode", "backup_mode", "bool", false],
  ["backup-dir", "backup_dir", "text", ""],
];

function applyConfigToForm() {
  for (const [id, key, kind, def] of FIELDS) {
    const v = cfg[key] ?? def;
    if (kind === "bool") inp(id).checked = !!v;
    else if (kind === "num") inp(id).value = String(v);
    else if (v !== "" && v !== undefined) (inp(id) as HTMLInputElement | HTMLSelectElement).value = String(v);
  }
  // 旧バージョンの設定には検索用の保存先/ローダーがないため、プラグインタブの値を引き継ぐ
  if (!val("psearch-dl-dir")) inp("psearch-dl-dir").value = val("plugins-dir");
  if (!cfg.psearch_loader) sel("psearch-loader").value = sel("plugin-loader").value;
}

async function saveAllConfig() {
  // window_bounds などは main 側が管理しているので、古い値で上書きしないよう除外する
  const { window_bounds, window_maximized, ...rest } = cfg ?? {};
  void window_bounds; void window_maximized;
  const data: any = { ...rest, theme: document.body.dataset.theme ?? "light" };
  for (const [id, key, kind, def] of FIELDS) {
    if (kind === "bool") data[key] = checked(id);
    else if (kind === "num") data[key] = id === "concurrency" ? numVal(id, def, 1, 10) : numVal(id, def, 1, 30);
    else data[key] = inp(id).value.trim();
  }
  cfg = { ...cfg, ...data };
  try { await window.api.config.save(data); } catch { /* 保存失敗は動作に影響しない */ }
}

let saveTimer: number | undefined;
function scheduleSave() {
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveAllConfig(), 400);
}

// ══════════════════════════════════════════════════════════════
// 初期化
// ══════════════════════════════════════════════════════════════
async function main() {
  cfg = await window.api.config.load();

  for (const id of ["root-tabbar", "mod-tabbar", "lists-tabbar", "search-tabbar", "plugin-tabbar", "psearch-tabbar"]) initTabbar(id);

  fillSelect(sel("dl-mode"), DL_MODES);
  fillSelect(sel("search-dl-mode"), DL_MODES);
  fillSelect(sel("plugin-loader"), PLUGIN_LOADER_NAMES);
  fillSelect(sel("psearch-loader"), PLUGIN_LOADER_NAMES);
  fillSelect(sel("target-version"), MC_VERSIONS_FALLBACK);
  fillSelect(sel("search-version"), MC_VERSIONS_FALLBACK);
  // 保存済みのバージョンが一覧にない場合（新しい版など）も選択肢として残す
  for (const [id, key] of [["target-version", "target_version"], ["search-version", "search_version"]] as const) {
    const v = cfg[key];
    if (v && !Array.from(sel(id).options).some(o => o.value === v)) sel(id).add(new Option(v, v), 0);
  }
  applyConfigToForm();
  applyTheme(cfg.theme === "dark" ? "dark" : "light");

  for (const [id, key] of [["log-sys", "sys"], ["log-mod", "mod"], ["log-rp", "rp"], ["log-shader", "shader"], ["log-search", "search"],
    ["log-plugin", "plugin"], ["log-psearch", "psearch"], ["log-inspect", "inspect"]] as const) registerLogBox(key, $(id));

  wireGlobalControls();
  wireModTab();
  wireSearchTab();
  wirePluginTab();
  wirePluginSearchTab();
  wireInspectTab();
  wireIpcEvents();
  wireExtras();
  updateModeDescriptions();
  onBackupModeToggle();
  void fetchVersionsBg();

  // 変更のたびに保存する（ウィンドウを閉じる瞬間の非同期保存だけに頼らない）
  document.addEventListener("change", scheduleSave);
  window.addEventListener("beforeunload", () => { void saveAllConfig(); });
}

function fillSelect(el: HTMLSelectElement, values: string[]) {
  const current = el.value;
  el.innerHTML = "";
  for (const v of values) el.add(new Option(v, v));
  if (current && values.includes(current)) el.value = current;
}

function toastOk(message: string) {
  showToast(message, checked("toast-enabled"), numVal("toast-duration", 3, 1, 30));
}

// ══════════════════════════════════════════════════════════════
// テーマ
// ══════════════════════════════════════════════════════════════
function applyTheme(theme: "light" | "dark") {
  document.body.dataset.theme = theme;
  $("theme-btn").textContent = theme === "dark" ? "ライトモード" : "ダークモード";
}

// ══════════════════════════════════════════════════════════════
// 共通コントロール（フォルダ参照・クリア・テーマ・バックアップ等）
// ══════════════════════════════════════════════════════════════
function wireGlobalControls() {
  $("theme-btn").addEventListener("click", () => {
    applyTheme(document.body.dataset.theme === "dark" ? "light" : "dark");
    scheduleSave();
  });
  $("btn-cancel").addEventListener("click", () => {
    setStatus("中止しています...");
    $<HTMLButtonElement>("btn-cancel").disabled = true;
    void window.api.run.cancel();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-browse]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const target = inp(btn.dataset.browse!);
      const dir = await window.api.dialog.chooseFolder();
      if (!dir) return;
      target.value = dir;
      target.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-clear]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = inp(btn.dataset.clear!);
      target.value = "";
      target.dispatchEvent(new Event("change", { bubbles: true }));
      target.focus();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-clear-log]").forEach(btn => {
    btn.addEventListener("click", () => clearLog(btn.dataset.clearLog!));
  });

  $("backup-mode").addEventListener("change", onBackupModeToggle);
  $("btn-cf-show").addEventListener("click", () => {
    const el = inp("cf-api-key");
    const showing = el.type === "text";
    el.type = showing ? "password" : "text";
    $("btn-cf-show").textContent = showing ? "表示" : "隠す";
  });
  $("btn-api-guide").addEventListener("click", () => { void window.api.shell.openApiGuide().catch(e => alertError("エラー", cleanErr(e))); });
  $("gh-btn").addEventListener("click", () => { void window.api.shell.openExternal("https://github.com/29kiyo/Mc-Pack-Updater-TypeScript-Ver").catch(() => undefined); });

  $("dl-mode").addEventListener("change", updateModeDescriptions);
  $("search-dl-mode").addEventListener("change", updateModeDescriptions);
  $("btn-reset-target").addEventListener("click", () => { sel("target-version").selectedIndex = 0; scheduleSave(); });

  // 数値欄は範囲外の入力を即座に範囲内へ戻す
  inp("concurrency").addEventListener("change", () => { inp("concurrency").value = String(numVal("concurrency", 3, 1, 10)); });
  inp("toast-duration").addEventListener("change", () => { inp("toast-duration").value = String(numVal("toast-duration", 3, 1, 30)); });

  // 起動構成フォルダを指定したら、mods / resourcepacks / shaderpacks を自動で探して入力する
  inp("profile-dir").addEventListener("change", () => void detectProfile());
}

function onBackupModeToggle() {
  const on = checked("backup-mode");
  inp("backup-dir").disabled = !on;
  $<HTMLButtonElement>("backup-dir-browse").disabled = !on;
}

function updateModeDescriptions() {
  const descFor = (mode: string) => ({
    [DL_BOTH]: "Modrinthで検索し、なければCurseForgeも探します",
    [DL_CF_FIRST]: "CurseForgeで検索し、なければModrinthも探します（APIキーが必要）",
    [DL_MR]: "Modrinthのみ使用します（APIキーは不要）",
    [DL_CF]: "CurseForgeのみ使用します（APIキーが必要）",
  } as Record<string, string>)[mode] ?? "";
  const mode = sel("dl-mode").value;
  $("mode-desc").textContent = descFor(mode);
  const needCf = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF;
  inp("cf-api-key").disabled = !needCf;
  $<HTMLButtonElement>("btn-cf-show").disabled = !needCf;
  $("search-mode-desc").textContent = descFor(sel("search-dl-mode").value);
}

function setVerStatus(id: string, text: string, cls: "ok" | "warn" | "err" | "") {
  const el = $(id);
  el.textContent = text;
  el.className = `status-txt${cls ? ` ${cls}` : ""}`;
}

async function fetchVersionsBg() {
  setVerStatus("ver-status", "取得中...", "");
  setVerStatus("search-ver-status", "取得中...", "");
  let res: { versions: string[]; offline: boolean };
  try {
    res = await window.api.mc.fetchVersions();
  } catch {
    res = { versions: MC_VERSIONS_FALLBACK, offline: true };
  }
  allVersions = res.versions;
  for (const [id, key] of [["target-version", "target_version"], ["search-version", "search_version"]] as const) {
    const cur = sel(id).value || cfg[key];
    fillSelect(sel(id), allVersions);
    if (cur && !allVersions.includes(cur)) sel(id).add(new Option(cur, cur), 0);
    sel(id).value = cur && Array.from(sel(id).options).some(o => o.value === cur) ? cur : allVersions[0];
  }
  if (res.offline) {
    setVerStatus("ver-status", "オフライン（内蔵の一覧を使用中）", "warn");
    setVerStatus("search-ver-status", "オフライン", "warn");
    appendLog("sys", "Minecraftバージョン一覧を取得できませんでした。内蔵の一覧を使用します。", "warn");
  } else {
    setVerStatus("ver-status", `${allVersions.length} 件取得`, "ok");
    setVerStatus("search-ver-status", `${allVersions.length} 件取得`, "ok");
    appendLog("sys", `Minecraftバージョンを ${allVersions.length} 件取得しました（最新: ${allVersions[0]}）`, "ok");
  }
}

// ══════════════════════════════════════════════════════════════
// 実行の共通処理
// 例外が起きても必ず「実行中」状態を解除する（解除されないと以降の操作がすべて無反応になる）
// ══════════════════════════════════════════════════════════════
interface HealthSpec { dir: string; mcVer: string; loader: string; }

const openUrl = (url: string) => { void window.api.shell.openExternal(url).catch(e => notify(cleanErr(e), "warn")); };

/**
 * 実行中フラグを管理しながら処理を行う共通枠。
 * 例外が起きても必ず「実行中」状態を解除する（解除されないと以降の操作がすべて無反応になる）
 */
async function withRunning<T>(total: number, goTo: () => void, startStatus: string, job: () => Promise<T>): Promise<T | null> {
  if (running) { notify("現在実行中です。完了するか中止してから操作してください。", "warn"); return null; }
  running = true;
  setProgress(0, total);
  setCancelEnabled(true);
  setStatus(startStatus);
  goTo();
  try {
    return await job();
  } catch (e) {
    setStatus("エラーで終了しました");
    appendLog("sys", `エラー: ${cleanErr(e)}`, "err");
    alertError("実行中にエラーが発生しました", cleanErr(e));
    return null;
  } finally {
    running = false;
    setCancelEnabled(false);
    void saveAllConfig();
  }
}

function logHealth(rep: HealthReport) {
  appendLog("sys", `健全性チェック: ${rep.dir}（${rep.scanned} 個）`, "info");
  if (!rep.issues.length) { appendLog("sys", "  問題は見つかりませんでした", "ok"); return; }
  for (const i of rep.issues) appendLog("sys", `  [${i.severity === "error" ? "要対応" : "注意"}] ${i.file}: ${i.message}`, i.severity === "error" ? "err" : "warn");
}

/** 実行 → （Modなら）健全性チェック → 結果表 の流れ */
async function runAndReport(o: {
  total: number; goTo: () => void; title: string;
  run: () => Promise<RunResult>;
  health?: (res: RunResult) => HealthSpec | null;
  onRetry?: (failed: ResultEntry[]) => void;
}) {
  fatalShown = false;
  const out = await withRunning(o.total, o.goTo, "実行中...", async () => {
    const res = await o.run();
    let health: HealthReport | null = null;
    const spec = !res.cancelled ? (o.health?.(res) ?? null) : null;
    if (spec) {
      // すべてのModのアップデート・ダウンロードが終わったあと、自動で問題がないか調べる
      setStatus("健全性チェック中...");
      try {
        health = await window.api.health.run(spec.dir, spec.mcVer, spec.loader);
        logHealth(health);
      } catch (e) {
        appendLog("sys", `健全性チェックを実行できませんでした: ${cleanErr(e)}`, "warn");
      }
    }
    return { res, health };
  });
  if (!out) return;
  const { res, health } = out;
  setStatus(res.cancelled ? "中止しました" : "完了しました");
  if (fatalShown) return; // 実行できなかった場合は専用のエラー表示だけにする
  await showResultDialog({
    title: o.title, entries: res.entries, cancelled: res.cancelled, health,
    undoSessionId: res.undoSessionId,
    backupOutDir: res.backupOutDir ?? null,
    onOpenPath: (p) => { void window.api.shell.openPath(p); },
    onUndo: async (id) => { await revertAndRefresh(id); },
    onRetry: o.onRetry, onOpen: openUrl,
  });
}

const LOADER_DISPLAY: Record<string, string> = { fabric: "Fabric", forge: "Forge", neoforge: "NeoForge" };

/** 更新を始める前に、設定した更新先（Minecraft のバージョンとローダーなど）で間違いがないかを確認する */
function confirmTarget(facts: TargetFact[], opt: { backupMode: boolean; deleteOld: boolean; deleteFailed: boolean }, hasMods: boolean): Promise<boolean> {
  const notes: string[] = [];
  if (opt.backupMode) {
    notes.push("バックアップモード: 元のファイルは変更せず、別のフォルダへ保存します。");
  } else {
    if (opt.deleteOld) notes.push("更新後、古いファイルは取り除かれます（あとから「更新を元に戻す」で復元できます）。");
    else if (hasMods) notes.push("「古いファイルを削除する」がOFFのため、古いファイルは残ります。同じModが2つ入ると起動できなくなる場合があります。");
    if (opt.deleteFailed) notes.push("対応バージョンが見つからないものは取り除かれます（元に戻せます）。");
  }
  return showTargetConfirm({ title: "この設定で更新しますか？", facts, notes, confirmLabel: "更新する" });
}

// ── 元に戻す ─────────────────────────────────────────────
/** 元に戻したあと、読み込み済みの一覧を実際のフォルダの状態に合わせ直す */
async function reloadLoadedPanels() {
  for (const k of KINDS) if (panels[k.key].items.length && val(k.dirId)) await loadKindInto(k);
  if (pluginPanel.items.length && val("plugins-dir")) {
    try { pluginPanel.populate(await window.api.plugin.loadDir(val("plugins-dir"))); } catch { /* 読み込めなければそのまま */ }
  }
}

async function revertAndRefresh(id: string): Promise<string> {
  try {
    const r = await window.api.undo.revert(id);
    const parts = [`元に戻しました（復元 ${r.restored} 件、追加分の削除 ${r.removed} 件）`];
    if (r.skipped.length || r.errors.length) {
      alertError("一部を元に戻せませんでした", [...r.skipped, ...r.errors].join("\n"));
      parts.push(`戻せなかったもの ${r.skipped.length + r.errors.length} 件`);
    }
    appendLog("sys", parts.join(" / "), r.errors.length ? "warn" : "ok");
    await reloadLoadedPanels();
    notify(parts[0], "ok");
    return parts.join(" / ");
  } catch (e) {
    alertError("元に戻せませんでした", cleanErr(e));
    throw e;
  }
}

async function openUndoPicker() {
  if (running) { notify("実行中は元に戻せません。完了するか中止してから操作してください。", "warn"); return; }
  const sessions = await window.api.undo.list();
  if (!sessions.length) { notify("元に戻せる更新の記録がありません。", "warn"); return; }
  await showUndoPicker(sessions, revertAndRefresh);
}

// ── 健全性チェック（手動） ─────────────────────────────────
async function runHealthManual() {
  const dir = val("mods-dir");
  if (!dir) { notify("modsフォルダが指定されていません。「設定」タブで指定してください。", "warn"); return; }
  setStatus("健全性チェック中...");
  try {
    const rep = await window.api.health.run(dir, sel("target-version").value, sel("target-loader").value);
    logHealth(rep);
    setStatus("健全性チェックが完了しました");
    await showResultDialog({ title: "健全性チェック", entries: [], cancelled: false, health: rep, undoSessionId: null, onUndo: async () => undefined, onOpen: openUrl });
  } catch (e) {
    setStatus("健全性チェックできませんでした");
    alertError("健全性チェックできませんでした", cleanErr(e));
  }
}

// ── ドラッグ＆ドロップ / ショートカット ─────────────────────
function activeTab(barId: string): string {
  return (document.querySelector(`#${barId} .tab.active`) as HTMLElement | null)?.dataset.tab ?? "";
}

type DropContext = "mod-settings" | "mod-search" | "plugin-settings" | "plugin-search" | "plugin-inspect" | "global";
function dropContext(): DropContext {
  const root = activeTab("root-tabbar");
  if (root === "root-global") return "global";
  if (root === "root-plugin") {
    const sub = activeTab("plugin-tabbar");
    if (sub === "plugin-search") return "plugin-search";
    if (sub === "plugin-inspect") return "plugin-inspect";
    return "plugin-settings";
  }
  return activeTab("mod-tabbar") === "mod-search" ? "mod-search" : "mod-settings";
}

const DROP_HINT: Record<DropContext, string> = {
  "mod-settings": "フォルダをドロップして設定（起動構成 / mods / resourcepacks / shaderpacks）",
  "mod-search": "txt・csv・json をドロップして名前を読み込み / フォルダは保存先に設定",
  "plugin-settings": "pluginsフォルダをドロップして設定",
  "plugin-search": "txt・csv・json をドロップして名前を読み込み / フォルダは保存先に設定",
  "plugin-inspect": "判定したいフォルダをドロップ",
  "global": "バックアップの出力先フォルダをドロップ",
};

function setPathField(id: string, p: string) {
  const el = inp(id);
  el.value = p;
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function applyModFolder(dir: string): Promise<string> {
  const base = dir.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? "";
  const named: Record<string, [string, string]> = {
    mods: ["mods-dir", "mods フォルダ"], resourcepacks: ["rp-dir", "resourcepacks フォルダ"], shaderpacks: ["shader-dir", "shaderpacks フォルダ"],
  };
  if (named[base]) { setPathField(named[base][0], dir); return `${named[base][1]}を設定しました`; }
  // 起動構成（インスタンス）のフォルダかどうかは、中に mods などがあるかで判断する
  const found = await window.api.dir.loadProfile(dir).catch(() => ({} as Record<string, string>));
  if (Object.keys(found).length) { setPathField("profile-dir", dir); return "起動構成フォルダとして設定しました"; }
  setPathField("mods-dir", dir);
  return "mods フォルダとして設定しました（違う場合は設定タブで変更してください）";
}

async function handleDrop(files: File[]) {
  const dirs: string[] = [], plain: string[] = [];
  for (const f of files) {
    let p = "";
    try { p = window.api.drop.pathFor(f); } catch { /* パスを取得できないものは無視 */ }
    if (!p) continue;
    const t = await window.api.drop.pathType(p);
    if (t === "dir") dirs.push(p); else if (t === "file") plain.push(p);
  }
  if (!dirs.length && !plain.length) { notify("ドロップされたものを読み取れませんでした。", "warn"); return; }
  const ctx = dropContext();
  const done: string[] = [];

  const textFiles = plain.filter(p => /\.(txt|csv|json)$/i.test(p));
  if ((ctx === "mod-search" || ctx === "plugin-search") && textFiles.length) {
    const inputId = ctx === "mod-search" ? "search-input" : "psearch-input";
    const logKey = ctx === "mod-search" ? "search" : "psearch";
    for (const p of textFiles) { if (await importNamesFromPath(inputId, logKey, p, /\.json$/i.test(p))) done.push(p.split(/[\\/]/).pop()!); }
    if (done.length) return;
  }
  if (!dirs.length) { notify("ここにはフォルダをドロップしてください。", "warn"); return; }

  if (ctx === "mod-settings") {
    for (const d of dirs) done.push(await applyModFolder(d));
  } else if (ctx === "mod-search") {
    setPathField("search-dl-dir", dirs[0]); done.push("保存先を設定しました");
  } else if (ctx === "plugin-settings") {
    setPathField("plugins-dir", dirs[0]); done.push("pluginsフォルダを設定しました");
  } else if (ctx === "plugin-search") {
    setPathField("psearch-dl-dir", dirs[0]); done.push("保存先を設定しました");
  } else if (ctx === "plugin-inspect") {
    setPathField("inspect-dir", dirs[0]); done.push("判定するフォルダを設定しました");
  } else if (checked("backup-mode")) {
    setPathField("backup-dir", dirs[0]); done.push("バックアップの出力先を設定しました");
  } else {
    notify("バックアップモードがOFFのため、出力先は設定できません。", "warn"); return;
  }
  notify(done.join(" / "), "ok");
}

function wireExtras() {
  $("btn-undo-mod").addEventListener("click", () => void openUndoPicker());
  $("btn-undo-plugin").addEventListener("click", () => void openUndoPicker());
  $("btn-health").addEventListener("click", () => void runHealthManual());

  // ── ドラッグ＆ドロップ（フォルダ・リストファイルを窓に落として設定） ──
  let depth = 0;
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    setDropOverlay(true, DROP_HINT[dropContext()]);
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) setDropOverlay(false);
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    setDropOverlay(false);
    void handleDrop(Array.from(e.dataTransfer?.files ?? [])).catch(err => notify(cleanErr(err), "warn"));
  });

  // Ctrl+F: 表示中の一覧の絞り込み欄へ
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
    const box = Array.from(document.querySelectorAll<HTMLInputElement>(".filter-input")).find(x => x.offsetParent !== null);
    if (!box) return;
    e.preventDefault();
    box.focus();
    box.select();
  });
}

function validateCf(mode: string): boolean {
  if ((mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF) && !val("cf-api-key")) {
    alertError("CurseForgeのAPIキーが必要です", "選んだ取得先ではCurseForgeを使います。「Mod / パック」の設定でAPIキーを入力するか、取得先を「Modrinthのみ」に変更してください。");
    return false;
  }
  return true;
}

// ══════════════════════════════════════════════════════════════
// Mod / ResourcePack / Shader
// ══════════════════════════════════════════════════════════════
type Kind = "mod" | "rp" | "shader";
interface KindDef { key: Kind; label: string; listId: string; dirId: string; ext: string; mrType: string; cfClass: number; exportKey: string; }
const KINDS: KindDef[] = [
  { key: "mod", label: "Mod", listId: "list-mod", dirId: "mods-dir", ext: ".jar", mrType: MR_MOD, cfClass: CF_MOD, exportKey: "mod" },
  { key: "rp", label: "ResourcePack", listId: "list-rp", dirId: "rp-dir", ext: ".zip", mrType: MR_RP, cfClass: CF_RP, exportKey: "resourcepack" },
  { key: "shader", label: "Shader", listId: "list-shader", dirId: "shader-dir", ext: ".zip", mrType: MR_SHADE, cfClass: CF_SHADE, exportKey: "shader" },
];
const panels = {} as Record<Kind, FileListPanel>;

function buildPanels() {
  for (const k of KINDS) {
    panels[k.key] = new FileListPanel($(k.listId), {
      columns: k.key === "mod"
        ? [{ key: "version", label: "バージョン", width: "130px" }, { key: "loader", label: "Loader", width: "80px" }]
        : [],
      toolbarButtons: [
        { label: "再読み込み", onClick: () => void loadKind(k, true) },
        { label: "リスト出力", onClick: () => void exportList(panels[k.key].items.map(i => i.name || i.display_name || i.filename), k.exportKey, sel("target-version").value) },
        { label: "選択を更新", primary: true, needsIdle: true, onClick: () => void startKinds([k]) },
      ],
      withSidePanel: true,
      emptyText: "まだ読み込まれていません。「設定」タブでフォルダを指定し、「フォルダを読み込む」を押してください。",
      verFetchFn: item => window.api.mod.versionOptions(item, sel("target-version").value, sel("target-loader").value, k.mrType),
    });
  }
}

function wireModTab() {
  buildPanels();
  $("btn-load-all").addEventListener("click", () => void loadAll());
  $("btn-update-all").addEventListener("click", () => void startKinds(KINDS));
}

async function detectProfile() {
  const base = val("profile-dir");
  if (!base) return;
  try {
    const found = await window.api.dir.loadProfile(base);
    const keys = Object.keys(found);
    if (!keys.length) { notify("mods / resourcepacks / shaderpacks フォルダが見つかりませんでした。", "warn"); return; }
    for (const [k, v] of Object.entries(found)) inp(k.replace("_dir", "-dir")).value = v;
    appendLog("sys", `起動構成を検出しました: ${base}`, "info");
    notify(`${keys.length} 件のフォルダを自動入力しました。`, "ok");
    scheduleSave();
  } catch (e) {
    notify(cleanErr(e), "warn");
  }
}

function buildExportFilename(kindKey: string, mcVersion?: string): string {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const ts = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
  // プラグインはMCバージョンに紐付かないため省略する
  if (kindKey === "plugin") return `${kindKey}_${ts}.txt`;
  return `${mcVersion || "unknown"}_${kindKey}_${ts}.txt`;
}

async function exportList(names: string[], kindKey: string, mcVersion?: string) {
  if (!names.length) { notify("出力するリストが空です。先にフォルダを読み込んでください。", "warn"); return; }
  try {
    const path = await window.api.dialog.saveFile(buildExportFilename(kindKey, mcVersion));
    if (!path) return;
    await window.api.fs.writeTextFile(path, names.join("\n") + "\n");
    alertInfo("出力完了", `${names.length} 件を出力しました。`);
  } catch (e) {
    alertError("リストを出力できませんでした", cleanErr(e));
  }
}

/** 1種類のフォルダを読み込む。指定なしは "skip"、失敗は "fail"（メッセージ付き） */
async function loadKindInto(k: KindDef): Promise<{ status: "ok" | "skip" | "fail"; count: number; error?: string }> {
  const dir = val(k.dirId);
  if (!dir) return { status: "skip", count: 0 };
  try {
    appendLog("sys", `${k.label}: 読み込み中...`, "info");
    const items = await window.api.dir.load(dir, k.ext);
    panels[k.key].populate(items);
    appendLog("sys", `${k.label}: ${items.length} 件読み込み完了`, items.length ? "ok" : "warn");
    return { status: "ok", count: items.length };
  } catch (e) {
    appendLog("sys", `${k.label}: ${cleanErr(e)}`, "err");
    return { status: "fail", count: 0, error: cleanErr(e) };
  }
}

function afterLoadNavigate(first: KindDef) {
  if (!checked("auto-switch-tab")) return;
  selectTab("root-tabbar", "root-mod");
  selectTab("mod-tabbar", "mod-lists");
  selectTab("lists-tabbar", first.listId);
}

async function loadKind(k: KindDef, fromList = false) {
  if (!val(k.dirId)) { notify(`${k.label} のフォルダが指定されていません。「設定」タブで指定してください。`, "warn"); return; }
  const r = await loadKindInto(k);
  if (r.status === "fail") { alertError(`${k.label} を読み込めませんでした`, r.error ?? ""); return; }
  if (!fromList) afterLoadNavigate(k);
  toastOk(r.count ? `${k.label} を ${r.count} 件読み込みました。` : `${k.label} のファイルが見つかりませんでした。`);
}

async function loadAll() {
  const loaded: string[] = [];
  const errors: string[] = [];
  let first: KindDef | null = null;
  for (const k of KINDS) {
    const r = await loadKindInto(k);
    if (r.status === "ok") { loaded.push(`${k.label} ${r.count} 件`); if (!first && r.count) first = k; }
    else if (r.status === "fail") errors.push(`${k.label}: ${r.error}`);
  }
  if (errors.length) alertError("読み込めないフォルダがあります", errors.join("\n"));
  if (!loaded.length && !errors.length) { notify("フォルダが指定されていません。「参照...」で指定してください。", "warn"); return; }
  if (loaded.length) {
    if (first) afterLoadNavigate(first);
    toastOk(`${loaded.join("、")} を読み込みました。`);
  }
}

function buildTasks(k: KindDef) {
  return panels[k.key].getSelected().map(it => ({
    item: { filename: it.filename, path: it.path, name: it.name, mod_id: it.mod_id, version: it.version, _ver_override: panels[k.key].getVersionOverride(it.filename) },
    outDir: val(k.dirId),
    mrType: k.mrType, cfClass: k.cfClass, key: k.key,
  }));
}

async function startKinds(kinds: KindDef[], skipConfirm = false) {
  const mode = sel("dl-mode").value;
  if (!validateCf(mode)) return;
  const tasks = kinds.flatMap(buildTasks);
  if (!tasks.length) {
    const any = kinds.some(k => panels[k.key].items.length);
    notify(any ? "更新する項目にチェックを入れてください。" : "先に「フォルダを読み込む」を実行してください。", "warn");
    return;
  }
  if (tasks.some(t => !t.outDir)) { notify("フォルダが指定されていない項目があります。", "warn"); return; }
  const singleType = kinds.length === 1 ? kinds[0].mrType : null;
  const opt = {
    mcVer: sel("target-version").value, loader: sel("target-loader").value, mode, cfKey: val("cf-api-key"),
    deleteOld: checked("opt-delete-old"), deleteFailed: checked("opt-delete-failed"),
    autoDeps: checked("opt-auto-deps"), strictDeps: checked("opt-strict-deps"),
    backupMode: checked("backup-mode"), backupDir: val("backup-dir"),
    singleType, concurrency: numVal("concurrency", 3, 1, 10),
  };
  if (opt.backupMode && !opt.backupDir) { alertError("バックアップの出力先が未指定です", "「全体設定」でバックアップの出力先フォルダを指定してください。"); return; }
  const hasMods = tasks.some(t => t.key === "mod");

  if (!skipConfirm) {
    const counts = KINDS.map(k => ({ k, n: tasks.filter(t => t.key === k.key).length })).filter(x => x.n).map(x => `${x.k.label} ${x.n} 件`).join("、");
    const facts: TargetFact[] = [
      { label: "Minecraft", value: opt.mcVer, strong: true },
      { label: "Mod Loader", value: LOADER_DISPLAY[opt.loader] ?? opt.loader, strong: true },
      { label: "対象", value: counts },
      { label: "更新方法", value: opt.backupMode ? `別フォルダへ保存（${opt.backupDir}）` : "元のファイルを更新" },
    ];
    if (!await confirmTarget(facts, opt, hasMods)) return;
  }

  await runAndReport({
    total: tasks.length,
    goTo: () => { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-log"); },
    title: "更新が完了しました",
    run: () => window.api.run.mod(tasks, opt),
    health: (res) => (hasMods && res.modDir ? { dir: res.modDir, mcVer: opt.mcVer, loader: opt.loader } : null),
    onRetry: retryKinds,
  });
}

/** 失敗した項目だけを選び直して、確認なしでもう一度実行する */
function retryKinds(failed: ResultEntry[]) {
  for (const k of KINDS) {
    const ids = failed.filter(f => f.key === k.key && !f.id.startsWith("dep:")).map(f => f.id);
    panels[k.key].selectOnly(new Set(ids));
  }
  void startKinds(KINDS, true);
}

// ══════════════════════════════════════════════════════════════
// Mod検索
// ══════════════════════════════════════════════════════════════
let searchPanel: FileListPanel;
let searchSeq = 0;

function selectedSearchType(): "Mod" | "ResourcePack" | "Shader" {
  const v = (document.querySelector('input[name="search-mr-type"]:checked') as HTMLInputElement | null)?.value;
  return v === "ResourcePack" || v === "Shader" ? v : "Mod";
}
const SEARCH_TYPES = {
  Mod: { mr: MR_MOD, cf: CF_MOD }, ResourcePack: { mr: MR_RP, cf: CF_RP }, Shader: { mr: MR_SHADE, cf: CF_SHADE },
};

function wireSearchTab() {
  searchPanel = new FileListPanel($("search-list"), {
    columns: [{ key: "status", label: "状態", width: "130px" }],
    statusColumn: true,
    withSidePanel: true,
    emptyText: "まだ何も追加されていません。「入力」タブで名前を入力し、「一覧に追加」を押してください。",
    toolbarButtons: [
      { label: "選択を削除", onClick: () => searchPanel.removeSelected() },
      { label: "リスト出力", onClick: () => void exportList(searchPanel.items.map(i => i.name), SEARCH_TYPES[selectedSearchType()].mr, sel("search-version").value) },
      { label: "選択をダウンロード", primary: true, needsIdle: true, onClick: () => void searchStartDownload() },
    ],
    verFetchFn: item => window.api.mod.versionOptions(item, sel("search-version").value, sel("search-loader").value, SEARCH_TYPES[selectedSearchType()].mr),
  });

  $("btn-search-load-txt").addEventListener("click", () => void loadNamesFile("search-input", "search", ["txt", "csv"], false));
  $("btn-search-load-json").addEventListener("click", () => void loadNamesFile("search-input", "search", ["json"], true));
  $("btn-search-clear").addEventListener("click", () => { inp("search-input").value = ""; inp("search-input").focus(); });
  $("btn-search-add").addEventListener("click", () => searchAddToList());
}

function parseNames(text: string): string[] {
  return text.split(/[,\n、]/).map(s => s.trim()).filter(Boolean);
}

/** 指定したファイル（txt / csv / json）から名前を読み込み、入力欄の末尾へ追記する */
async function importNamesFromPath(inputId: string, logKey: string, path: string, isJson: boolean): Promise<boolean> {
  try {
    const raw = await window.api.fs.readTextFile(path);
    let names: string[];
    if (isJson) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) names = data.filter((x: any) => typeof x === "string" && x.trim());
      else {
        const key = ["mods", "modlist", "mods_list", "modIds", "mod_ids", "plugins"].find(k => Array.isArray(data[k]));
        names = key ? data[key] : Object.keys(data);
      }
    } else {
      names = parseNames(raw);
    }
    names = names.map(n => String(n).trim()).filter(Boolean);
    if (!names.length) { notify("名前が見つかりませんでした。", "warn"); return false; }
    const box = inp(inputId) as unknown as HTMLTextAreaElement;
    const existing = box.value.trim();
    box.value = (existing ? existing + ", " : "") + names.join(", ");
    appendLog(logKey, `${path.split(/[\\/]/).pop()} から ${names.length} 件読み込みました`, "info");
    notify(`${names.length} 件を入力欄に追加しました。`, "ok");
    return true;
  } catch (e) {
    alertError("ファイルを読み込めませんでした", cleanErr(e));
    return false;
  }
}

/** txt / csv / json から名前を読み込む（ファイル選択ダイアログ） */
async function loadNamesFile(inputId: string, logKey: string, exts: string[], isJson: boolean) {
  try {
    const path = await window.api.dialog.chooseFile([{ name: isJson ? "JSON" : "テキスト/CSV", extensions: exts }]);
    if (path) await importNamesFromPath(inputId, logKey, path, isJson);
  } catch (e) {
    alertError("ファイルを読み込めませんでした", cleanErr(e));
  }
}

function searchAddToList() {
  const names = parseNames(inp("search-input").value);
  if (!names.length) { notify("Mod名を入力してください。", "warn"); inp("search-input").focus(); return; }
  // 追加は「追記」。既に一覧にある名前は重複させない
  const have = new Set(searchPanel.items.map(i => String(i.name).toLowerCase()));
  let added = 0;
  for (const n of names) {
    if (have.has(n.toLowerCase())) continue;
    have.add(n.toLowerCase());
    searchPanel.addItem({ filename: `srch_${searchSeq++}_${n}`, name: n, status: "待機中" });
    added++;
  }
  appendLog("search", `${added} 件を一覧に追加しました${added < names.length ? `（重複 ${names.length - added} 件は除外）` : ""}`, "ok");
  toastOk(`${added} 件を一覧に追加しました。`);
  selectTab("search-tabbar", "search-list");
  if (checked("auto-switch-tab")) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-search"); }
}

async function searchStartDownload() {
  const selected = searchPanel.getSelected();
  if (!selected.length) { notify("ダウンロードする項目にチェックを入れてください。", "warn"); return; }
  const outDir = val("search-dl-dir");
  if (!outDir) { alertError("保存先が未指定です", "「入力」タブで保存先フォルダを指定してください。"); return; }
  const mode = sel("search-dl-mode").value;
  if (!validateCf(mode)) return;
  const t = SEARCH_TYPES[selectedSearchType()];

  const items = selected.map(it => ({ iid: it.filename, name: it.name, ver_override: searchPanel.getVersionOverride(it.filename) }));
  const opt = {
    outDir, mcVer: sel("search-version").value, loader: sel("search-loader").value,
    mode, cfKey: val("cf-api-key"), mrType: t.mr, cfClass: t.cf,
    autoDeps: checked("search-auto-deps"), strictDeps: checked("search-strict-deps"),
    concurrency: numVal("concurrency", 3, 1, 10),
  };
  for (const it of items) searchPanel.setItemStatus(it.iid, "待機中");
  await runAndReport({
    total: items.length,
    goTo: () => { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-search"); selectTab("search-tabbar", "search-list"); },
    title: "ダウンロードが完了しました",
    run: () => window.api.run.search(items, opt),
    health: (res) => (t.mr === MR_MOD && res.modDir ? { dir: res.modDir, mcVer: opt.mcVer, loader: opt.loader } : null),
    onRetry: (failed) => { searchPanel.selectOnly(new Set(failed.filter(f => !f.id.startsWith("dep:")).map(f => f.id))); void searchStartDownload(); },
  });
}

// ══════════════════════════════════════════════════════════════
// プラグイン
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// プラグイン
// ══════════════════════════════════════════════════════════════
let pluginPanel: FileListPanel;

function wirePluginTab() {
  pluginPanel = new FileListPanel($("plugin-list"), {
    columns: [{ key: "version", label: "バージョン", width: "130px" }],
    withSidePanel: true,
    emptyText: "まだ読み込まれていません。「設定」タブでフォルダを指定し、「フォルダを読み込む」を押してください。",
    toolbarButtons: [
      { label: "再読み込み", onClick: () => void loadPlugins(true) },
      { label: "リスト出力", onClick: () => void exportList(pluginPanel.items.map(i => i.name || i.filename), "plugin") },
      { label: "選択を更新", primary: true, needsIdle: true, onClick: () => void startPluginUpdate() },
    ],
    verFetchFn: item => window.api.plugin.versionOptions(item.name, PLUGIN_LOADER_MAP[sel("plugin-loader").value]),
  });
  $("btn-load-plugins").addEventListener("click", () => void loadPlugins());
  $("btn-update-plugins").addEventListener("click", () => void startPluginUpdate());
}

async function loadPlugins(fromList = false) {
  const dir = val("plugins-dir");
  if (!dir) { notify("pluginsフォルダが指定されていません。「設定」タブで指定してください。", "warn"); return; }
  try {
    appendLog("plugin", "読み込み中...", "info");
    const items = await window.api.plugin.loadDir(dir);
    pluginPanel.populate(items);
    appendLog("plugin", `${items.length} 件読み込み完了`, items.length ? "ok" : "warn");
    if (!fromList && checked("auto-switch-tab")) { selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-list"); }
    toastOk(items.length ? `プラグインを ${items.length} 件読み込みました。` : "JARファイルが見つかりませんでした。");
  } catch (e) {
    alertError("プラグインを読み込めませんでした", cleanErr(e));
  }
}

async function startPluginUpdate(skipConfirm = false) {
  const selected = pluginPanel.getSelected();
  if (!selected.length) {
    notify(pluginPanel.items.length ? "更新するプラグインにチェックを入れてください。" : "先に「フォルダを読み込む」を実行してください。", "warn");
    return;
  }
  const plugins = selected.map(p => ({ filename: p.filename, path: p.path, name: p.name, version: p.version, depend: p.depend ?? [], ver_override: pluginPanel.getVersionOverride(p.filename) }));
  const opt = {
    outDir: val("plugins-dir"),
    loaderName: sel("plugin-loader").value,
    deleteOld: checked("plugin-delete-old"),
    deleteFailed: checked("plugin-delete-failed"),
    autoDeps: checked("plugin-auto-deps"),
    backupMode: checked("backup-mode"),
    backupDir: val("backup-dir"),
    existingNames: pluginPanel.items.map(i => i.name),
    concurrency: numVal("concurrency", 3, 1, 10),
  };
  if (!opt.outDir) { notify("pluginsフォルダが指定されていません。", "warn"); return; }
  if (opt.backupMode && !opt.backupDir) { alertError("バックアップの出力先が未指定です", "「全体設定」でバックアップの出力先フォルダを指定してください。"); return; }

  if (!skipConfirm) {
    const facts: TargetFact[] = [
      { label: "Plugin Loader", value: opt.loaderName, strong: true },
      { label: "対象", value: `プラグイン ${plugins.length} 件` },
      { label: "更新方法", value: opt.backupMode ? `別フォルダへ保存（${opt.backupDir}）` : "元のファイルを更新" },
    ];
    if (!await confirmTarget(facts, opt, false)) return;
  }

  await runAndReport({
    total: plugins.length,
    goTo: () => { selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-log"); },
    title: "更新が完了しました",
    run: () => window.api.run.plugin(plugins, opt),
    onRetry: (failed) => {
      pluginPanel.selectOnly(new Set(failed.filter(f => !f.id.startsWith("dep:")).map(f => f.id)));
      void startPluginUpdate(true);
    },
  });
}

// ── プラグイン名で検索（一覧なし・直接ダウンロード） ──
let psearchSeq = 0;

function wirePluginSearchTab() {
  $("btn-psearch-load-txt").addEventListener("click", () => void loadNamesFile("psearch-input", "psearch", ["txt", "csv"], false));
  $("btn-psearch-load-json").addEventListener("click", () => void loadNamesFile("psearch-input", "psearch", ["json"], true));
  $("btn-psearch-clear").addEventListener("click", () => { inp("psearch-input").value = ""; inp("psearch-input").focus(); });
  $("btn-psearch-add").addEventListener("click", () => void psearchStartDownload());
}

async function psearchStartDownload() {
  const names = parseNames(inp("psearch-input").value);
  if (!names.length) { notify("プラグイン名を入力してください。", "warn"); inp("psearch-input").focus(); return; }
  const outDir = val("psearch-dl-dir");
  if (!outDir) { alertError("保存先が未指定です", "保存先フォルダを指定してください。"); return; }
  const items = names.map(n => ({ iid: `psrch_${psearchSeq++}_${n}`, name: n, ver_override: null }));
  const loaderName = sel("psearch-loader").value;
  await runAndReport({
    total: items.length,
    goTo: () => { selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-search"); selectTab("psearch-tabbar", "psearch-log"); },
    title: "ダウンロードが完了しました",
    run: () => window.api.run.psearch(items, outDir, loaderName, numVal("concurrency", 3, 1, 10)),
    onRetry: (failed) => {
      inp("psearch-input").value = failed.map(f => f.name).join(", ");
      void psearchStartDownload();
    },
  });
}

// ── 種類の判定 ──
function wireInspectTab() {
  $("btn-inspect").addEventListener("click", async () => {
    const dir = val("inspect-dir");
    if (!dir) { notify("判定するフォルダを指定してください。", "warn"); return; }
    clearLog("inspect");
    try {
      await window.api.run.inspect(dir);
    } catch (e) {
      alertError("判定できませんでした", cleanErr(e));
    }
  });
}

// ══════════════════════════════════════════════════════════════
// main プロセスからの通知（ログ・進捗・追加項目）
// ══════════════════════════════════════════════════════════════
function wireIpcEvents() {
  window.api.on.log(({ key, msg, tag }) => appendLog(key, msg, tag));
  window.api.on.status(setStatus);
  window.api.on.progress((v) => setProgress(v));
  window.api.on.addItem(({ key, item }) => { panels[key as Kind]?.addItem(item as FLItem); });
  window.api.on.fatal((msg) => { fatalShown = true; alertError("実行できませんでした", msg); });
  window.api.on.searchLog(({ msg, tag }) => appendLog("search", msg, tag));
  window.api.on.searchItemStatus(({ iid, status }) => searchPanel?.setItemStatus(iid, status));
  window.api.on.pluginLog(({ msg, tag }) => appendLog("plugin", msg, tag));
  window.api.on.psearchLog(({ msg, tag }) => appendLog("psearch", msg, tag));
  window.api.on.inspectRow(({ name, loaders, tag }) => {
    const label: Record<string, string> = { plugin: "Plugin Loader", proxy: "プロキシ", unknown: "判定不明" };
    const logTag = ({ plugin: "ok", proxy: "info", unknown: "err" } as Record<string, string>)[tag] ?? "";
    appendLog("inspect", `${label[tag] ?? tag}  |  ${name}  |  ${loaders}`, logTag);
  });
  window.api.on.inspectDone(() => appendLog("inspect", "判定が完了しました", "info"));
}

main().catch(err => {
  console.error(err);
  alertError("初期化エラー", String(err));
});
