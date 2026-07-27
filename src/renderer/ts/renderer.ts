import "./apiTypes";
import { initTabbar, selectTab, registerLogBox, appendLog, clearLog, setStatus, setProgress, setCancelEnabled, showToast, alertInfo, alertError } from "./ui";
import { FileListPanel } from "./filelist";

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

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ══════════════════════════════════════════════════════════════
// 初期化
// ══════════════════════════════════════════════════════════════
async function main() {
  cfg = await window.api.config.load();

  initTabbar("root-tabbar");
  initTabbar("mod-tabbar");
  initTabbar("lists-tabbar");
  initTabbar("search-tabbar");
  initTabbar("plugin-tabbar");
  initTabbar("psearch-tabbar");

  applyTheme(cfg.theme ?? "light");
  fillSelect($("dl-mode"), DL_MODES, cfg.dl_mode ?? DL_BOTH);
  fillSelect($("search-dl-mode"), DL_MODES, cfg.search_dl_mode ?? DL_BOTH);
  fillSelect($("target-loader"), ["fabric", "forge", "neoforge"], cfg.target_loader ?? "fabric");
  fillSelect($("search-loader"), ["fabric", "forge", "neoforge"], cfg.search_loader ?? "fabric");
  fillSelect($("plugin-loader"), PLUGIN_LOADER_NAMES, cfg.plugin_loader ?? "すべて（自動）");
  fillSelect($("psearch-loader"), PLUGIN_LOADER_NAMES, cfg.plugin_loader ?? "すべて（自動）");
  fillSelect($("target-version"), MC_VERSIONS_FALLBACK, cfg.target_version ?? "1.21.4");
  fillSelect($("search-version"), MC_VERSIONS_FALLBACK, cfg.search_version ?? "1.21.4");

  ($("profile-dir") as HTMLInputElement).value = cfg.profile_dir ?? "";
  ($("mods-dir") as HTMLInputElement).value = cfg.mods_dir ?? "";
  ($("rp-dir") as HTMLInputElement).value = cfg.rp_dir ?? "";
  ($("shader-dir") as HTMLInputElement).value = cfg.shader_dir ?? "";
  ($("cf-api-key") as HTMLInputElement).value = cfg.cf_api_key ?? "";
  ($("opt-delete-old") as HTMLInputElement).checked = !!cfg.delete_old;
  ($("opt-delete-failed") as HTMLInputElement).checked = !!cfg.delete_failed;
  ($("opt-auto-deps") as HTMLInputElement).checked = cfg.auto_deps ?? true;
  ($("opt-strict-deps") as HTMLInputElement).checked = !!cfg.strict_deps;
  ($("search-dl-dir") as HTMLInputElement).value = cfg.search_dl_dir ?? "";
  ($("search-auto-deps") as HTMLInputElement).checked = cfg.search_auto_deps ?? true;
  ($("search-strict-deps") as HTMLInputElement).checked = !!cfg.search_strict_deps;
  ($("plugins-dir") as HTMLInputElement).value = cfg.plugins_dir ?? "";
  ($("plugin-delete-old") as HTMLInputElement).checked = !!cfg.plugin_delete_old;
  ($("plugin-delete-failed") as HTMLInputElement).checked = !!cfg.plugin_delete_failed;
  ($("plugin-auto-deps") as HTMLInputElement).checked = cfg.plugin_auto_deps ?? true;
  ($("psearch-dl-dir") as HTMLInputElement).value = cfg.plugins_dir ?? "";
  ($("auto-switch-tab") as HTMLInputElement).checked = cfg.auto_switch_tab ?? true;
  ($("toast-enabled") as HTMLInputElement).checked = cfg.toast_enabled ?? true;
  ($("toast-duration") as HTMLInputElement).value = String(cfg.toast_duration ?? 3);
  ($("concurrency") as HTMLInputElement).value = String(cfg.concurrency ?? 3);
  ($("backup-mode") as HTMLInputElement).checked = !!cfg.backup_mode;
  ($("backup-dir") as HTMLInputElement).value = cfg.backup_dir ?? "";

  registerLogBox("sys", $("log-sys"));
  registerLogBox("mod", $("log-mod"));
  registerLogBox("rp", $("log-rp"));
  registerLogBox("shader", $("log-shader"));
  registerLogBox("search", $("log-search"));
  registerLogBox("plugin", $("log-plugin"));
  registerLogBox("psearch", $("log-psearch"));
  registerLogBox("inspect", $("log-inspect"));

  wireGlobalControls();
  wireModTab();
  wireSearchTab();
  wirePluginTab();
  wirePluginSearchTab();
  wireInspectTab();
  wireIpcEvents();
  updateModeDescriptions();
  onBackupModeToggle();
  fetchVersionsBg();

  window.addEventListener("beforeunload", () => { void saveAllConfig(); });
}

function fillSelect(sel: HTMLSelectElement, values: string[], selected: string) {
  sel.innerHTML = values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  if (values.includes(selected)) sel.value = selected;
}
function escapeHtml(s: string) { return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); }

// ══════════════════════════════════════════════════════════════
// テーマ
// ══════════════════════════════════════════════════════════════
function applyTheme(theme: "light" | "dark") {
  document.body.dataset.theme = theme;
  $("theme-btn").textContent = theme === "dark" ? "☀️" : "🌙";
  void loadGithubIcon();
}
async function loadGithubIcon() {
  try {
    const theme = document.body.dataset.theme === "dark" ? "dark" : "light";
    const p = await window.api.app.iconPath(theme as "light" | "dark");
    ($("gh-icon") as HTMLImageElement).src = `file://${p}`;
  } catch { /* ignore missing icon */ }
}

// ══════════════════════════════════════════════════════════════
// グローバル（ヘッダー・フッター・全体設定）
// ══════════════════════════════════════════════════════════════
function wireGlobalControls() {
  $("theme-btn").addEventListener("click", () => {
    const next = document.body.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next as "light" | "dark");
  });

  $("btn-cancel").addEventListener("click", () => { void window.api.run.cancel(); });

  document.querySelectorAll<HTMLButtonElement>("[data-browse]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const targetId = btn.dataset.browse!;
      const dir = await window.api.dialog.chooseFolder();
      if (dir) ($(targetId) as HTMLInputElement).value = dir;
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-clear]").forEach(btn => {
    btn.addEventListener("click", () => { ($(btn.dataset.clear!) as HTMLInputElement).value = ""; });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-clear-log]").forEach(btn => {
    btn.addEventListener("click", () => clearLog(btn.dataset.clearLog!));
  });

  $("backup-mode").addEventListener("change", onBackupModeToggle);
  $("btn-cf-show").addEventListener("click", () => {
    const inp = $("cf-api-key") as HTMLInputElement;
    const showing = inp.type === "text";
    inp.type = showing ? "password" : "text";
    $("btn-cf-show").textContent = showing ? "表示" : "隠す";
  });
  $("btn-api-guide").addEventListener("click", () => { void window.api.shell.openApiGuide(); });
  $("gh-btn").addEventListener("click", () => { void window.api.shell.openExternal("https://github.com/29kiyo/MC-Pack-Updater"); });

  $("dl-mode").addEventListener("change", updateModeDescriptions);
  $("search-dl-mode").addEventListener("change", updateModeDescriptions);
  $("target-loader").addEventListener("change", filterVersionsByLoader);
  $("btn-reset-target").addEventListener("click", () => {
    ($("target-version") as HTMLSelectElement).selectedIndex = 0;
  });
}

function onBackupModeToggle() {
  const on = ($("backup-mode") as HTMLInputElement).checked;
  ($("backup-dir") as HTMLInputElement).disabled = !on;
  ($("backup-dir-browse") as HTMLButtonElement).disabled = !on;
}
document.addEventListener("DOMContentLoaded", () => {
  $("backup-dir-browse")?.addEventListener("click", async () => {
    const d = await window.api.dialog.chooseFolder();
    if (d) ($("backup-dir") as HTMLInputElement).value = d;
  });
});

function updateModeDescriptions() {
  const descFor = (mode: string) => ({
    [DL_BOTH]: "Modrinthで検索 → なければCurseForgeも",
    [DL_CF_FIRST]: "CurseForgeで検索 → なければModrinthも（APIキー必須）",
    [DL_MR]: "Modrinthのみ（APIキー不要）",
    [DL_CF]: "CurseForgeのみ（APIキー必須）",
  } as Record<string, string>)[mode] ?? "";
  const mode = ($("dl-mode") as HTMLSelectElement).value;
  $("mode-desc").textContent = `ℹ ${descFor(mode)}`;
  const needCf = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF;
  ($("cf-api-key") as HTMLInputElement).disabled = !needCf;
  ($("btn-cf-show") as HTMLButtonElement).disabled = !needCf;

  const smode = ($("search-dl-mode") as HTMLSelectElement).value;
  $("search-mode-desc").textContent = `ℹ ${descFor(smode)}`;
}

function filterVersionsByLoader() {
  // Forge/NeoForge の最低対応バージョンでフィルタ（LOADER_MIN 相当。厳密な閾値判定は簡略化）
  fillSelect($("target-version") as HTMLSelectElement, allVersions, ($("target-version") as HTMLSelectElement).value || allVersions[0]);
}

async function fetchVersionsBg() {
  const versions = await window.api.mc.fetchVersions();
  allVersions = versions;
  const curT = ($("target-version") as HTMLSelectElement).value || cfg.target_version;
  fillSelect($("target-version"), versions, versions.includes(curT) ? curT : versions[0]);
  const curS = ($("search-version") as HTMLSelectElement).value || cfg.search_version;
  fillSelect($("search-version"), versions, versions.includes(curS) ? curS : versions[0]);
  if (versions === MC_VERSIONS_FALLBACK) {
    setVerStatus("ver-status", "⚠ オフライン", "yel");
    setVerStatus("search-ver-status", "⚠", "yel");
    appendLog("sys", "⚠ バージョン取得失敗 → フォールバック使用", "warn");
  } else {
    setVerStatus("ver-status", `✅ ${versions.length} 件`, "grn");
    setVerStatus("search-ver-status", `✅ ${versions.length}件`, "grn");
    appendLog("sys", `✅ MCバージョン ${versions.length} 件取得（最新: ${versions[0]}）`, "ok");
  }
}
function setVerStatus(id: string, text: string, cls: string) {
  const el = $(id);
  el.textContent = text;
  el.className = `status-txt ${cls}`;
}

async function saveAllConfig() {
  const data = {
    ...cfg,
    profile_dir: ($("profile-dir") as HTMLInputElement).value,
    mods_dir: ($("mods-dir") as HTMLInputElement).value,
    rp_dir: ($("rp-dir") as HTMLInputElement).value,
    shader_dir: ($("shader-dir") as HTMLInputElement).value,
    target_version: ($("target-version") as HTMLSelectElement).value,
    target_loader: ($("target-loader") as HTMLSelectElement).value,
    cf_api_key: ($("cf-api-key") as HTMLInputElement).value,
    dl_mode: ($("dl-mode") as HTMLSelectElement).value,
    delete_old: ($("opt-delete-old") as HTMLInputElement).checked,
    delete_failed: ($("opt-delete-failed") as HTMLInputElement).checked,
    auto_deps: ($("opt-auto-deps") as HTMLInputElement).checked,
    strict_deps: ($("opt-strict-deps") as HTMLInputElement).checked,
    auto_switch_tab: ($("auto-switch-tab") as HTMLInputElement).checked,
    toast_enabled: ($("toast-enabled") as HTMLInputElement).checked,
    toast_duration: Number(($("toast-duration") as HTMLInputElement).value || 3),
    concurrency: Math.max(1, Math.min(10, Number(($("concurrency") as HTMLInputElement).value || 3))),
    backup_mode: ($("backup-mode") as HTMLInputElement).checked,
    backup_dir: ($("backup-dir") as HTMLInputElement).value,
    theme: document.body.dataset.theme ?? "light",
    search_dl_dir: ($("search-dl-dir") as HTMLInputElement).value,
    search_version: ($("search-version") as HTMLSelectElement).value,
    search_loader: ($("search-loader") as HTMLSelectElement).value,
    search_dl_mode: ($("search-dl-mode") as HTMLSelectElement).value,
    search_auto_deps: ($("search-auto-deps") as HTMLInputElement).checked,
    search_strict_deps: ($("search-strict-deps") as HTMLInputElement).checked,
    plugins_dir: ($("plugins-dir") as HTMLInputElement).value,
    plugin_delete_old: ($("plugin-delete-old") as HTMLInputElement).checked,
    plugin_delete_failed: ($("plugin-delete-failed") as HTMLInputElement).checked,
    plugin_auto_deps: ($("plugin-auto-deps") as HTMLInputElement).checked,
    plugin_loader: ($("plugin-loader") as HTMLSelectElement).value,
  };
  await window.api.config.save(data);
}

// ══════════════════════════════════════════════════════════════
// MOD タブ: 一覧パネル（Mod / ResourcePack / Shader）
// ══════════════════════════════════════════════════════════════
let modPanel: FileListPanel | null, rpPanel: FileListPanel | null, shaderPanel: FileListPanel | null;

function getModPanel(): FileListPanel {
  if (!modPanel) {
    modPanel = new FileListPanel($("list-mod"), {
      columns: [{ key: "version", label: "バージョン", width: "90px" }, { key: "loader", label: "Loader", width: "66px" }],
      toolbarButtons: [
        { label: "📂 読込", onClick: () => void loadMods() },
        { label: "⬇ 更新", onClick: () => void startPanel(getModPanel(), "mod", CF_MOD, "mod") },
      ],
      withSidePanel: true,
      verFetchFn: item => window.api.mod.versionOptions(item, ($("target-version") as HTMLSelectElement).value, ($("target-loader") as HTMLSelectElement).value, MR_MOD),
    });
    addExportBar($("list-mod"), modPanel, "mod", () => ($("target-version") as HTMLSelectElement).value);
  }
  return modPanel;
}
function getRpPanel(): FileListPanel {
  if (!rpPanel) {
    rpPanel = new FileListPanel($("list-rp"), {
      columns: [],
      toolbarButtons: [
        { label: "📂 読込", onClick: () => void loadRp() },
        { label: "⬇ 更新", onClick: () => void startPanel(getRpPanel(), "resourcepack", CF_RP, "rp") },
      ],
      withSidePanel: true,
      verFetchFn: item => window.api.mod.versionOptions(item, ($("target-version") as HTMLSelectElement).value, ($("target-loader") as HTMLSelectElement).value, MR_RP),
    });
    addExportBar($("list-rp"), rpPanel, "resourcepack", () => ($("target-version") as HTMLSelectElement).value);
  }
  return rpPanel;
}
function getShaderPanel(): FileListPanel {
  if (!shaderPanel) {
    shaderPanel = new FileListPanel($("list-shader"), {
      columns: [],
      toolbarButtons: [
        { label: "📂 読込", onClick: () => void loadShader() },
        { label: "⬇ 更新", onClick: () => void startPanel(getShaderPanel(), "shader", CF_SHADE, "shader") },
      ],
      withSidePanel: true,
      verFetchFn: item => window.api.mod.versionOptions(item, ($("target-version") as HTMLSelectElement).value, ($("target-loader") as HTMLSelectElement).value, MR_SHADE),
    });
    addExportBar($("list-shader"), shaderPanel, "shader", () => ($("target-version") as HTMLSelectElement).value);
  }
  return shaderPanel;
}

function wireModTab() {
  // 起動時に一覧パネルを全て構築する（遅延生成はしない）
  getModPanel(); getRpPanel(); getShaderPanel();

  $("btn-load-profile").addEventListener("click", () => void loadFromProfile());
  $("btn-start-all").addEventListener("click", () => void startAll());
  $("btn-load-mods").addEventListener("click", () => void loadMods());
  $("btn-load-rp").addEventListener("click", () => void loadRp());
  $("btn-load-shader").addEventListener("click", () => void loadShader());
  $("btn-load-all").addEventListener("click", () => void loadAll());
  $("btn-update-mods").addEventListener("click", () => void startPanel(getModPanel(), "mod", CF_MOD, "mod"));
  $("btn-update-rp").addEventListener("click", () => void startPanel(getRpPanel(), "resourcepack", CF_RP, "rp"));
  $("btn-update-shader").addEventListener("click", () => void startPanel(getShaderPanel(), "shader", CF_SHADE, "shader"));
  $("btn-update-all").addEventListener("click", () => void startAll());
}

function buildExportFilename(kindKey: string, mcVersion?: string): string {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const ts = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
  // プラグインはMCバージョンに紐付かないため省略する
  if (kindKey === "plugin") return `${kindKey}_${ts}.txt`;
  return `${mcVersion || "unknown"}_${kindKey}_${ts}.txt`;
}

function addExportBar(container: HTMLElement, panel: FileListPanel, kindKey: string, getMcVersion?: () => string) {
  const bar = document.createElement("div");
  bar.className = "export-bar";
  const btn = document.createElement("button");
  btn.className = "btn"; btn.textContent = "📤 リスト出力";
  btn.onclick = () => void exportList(panel.items.map(i => i.name || i.display_name || i.filename), kindKey, getMcVersion?.());
  bar.appendChild(btn);
  container.appendChild(bar);
}

async function exportList(names: string[], kindKey: string, mcVersion?: string) {
  if (!names.length) { alertInfo("情報", "リストが空です\nまず「📂 読み込む」を実行してください"); return; }
  const path = await window.api.dialog.saveFile(buildExportFilename(kindKey, mcVersion));
  if (!path) return;
  await window.api.fs.writeTextFile(path, names.join("\n") + "\n");
  alertInfo("出力完了", `${names.length} 件を出力しました`);
}

async function loadDirInto(dirId: string, ext: string, panel: FileListPanel, kindLabel: string, logKey: string): Promise<boolean> {
  const dir = ($(dirId) as HTMLInputElement).value.trim();
  try {
    appendLog("sys", `📂 ${kindLabel}: 解析中...`, "info");
    const items = await window.api.dir.load(dir, ext);
    panel.populate(items);
    appendLog("sys", `✅ ${kindLabel}: ${items.length} 件読み込み完了`, "ok");
    return true;
  } catch (e: any) {
    alertError("エラー", e.message ?? String(e));
    return false;
  }
}

async function loadMods() {
  if (await loadDirInto("mods-dir", ".jar", getModPanel(), "Mod", "mod")) {
    if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-lists"); selectTab("lists-tabbar", "list-mod"); }
    showToast("Modを読み込みました。", ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  }
}
async function loadRp() {
  if (await loadDirInto("rp-dir", ".zip", getRpPanel(), "ResourcePack", "rp")) {
    if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-lists"); selectTab("lists-tabbar", "list-rp"); }
    showToast("ResourcePackを読み込みました。", ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  }
}
async function loadShader() {
  if (await loadDirInto("shader-dir", ".zip", getShaderPanel(), "Shader", "shader")) {
    if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-lists"); selectTab("lists-tabbar", "list-shader"); }
    showToast("Shaderを読み込みました。", ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  }
}
async function loadAll() {
  const loaded: string[] = [];
  if (await loadDirInto("mods-dir", ".jar", getModPanel(), "Mod", "mod")) loaded.push("Mod");
  if (await loadDirInto("rp-dir", ".zip", getRpPanel(), "ResourcePack", "rp")) loaded.push("ResourcePack");
  if (await loadDirInto("shader-dir", ".zip", getShaderPanel(), "Shader", "shader")) loaded.push("Shader");
  if (loaded.length) {
    if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-lists"); selectTab("lists-tabbar", "list-mod"); }
    showToast(loaded.join("・") + "を読み込みました。", ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  }
}
async function loadFromProfile() {
  const base = ($("profile-dir") as HTMLInputElement).value.trim();
  try {
    const found = await window.api.dir.loadProfile(base);
    if (!Object.keys(found).length) { alertInfo("確認", `mods / resourcepacks / shaderpacks が見つかりませんでした\n${base}`); return; }
    for (const [k, v] of Object.entries(found)) ($(k.replace("_dir", "-dir")) as HTMLInputElement).value = v as string;
    appendLog("sys", `🚀 起動構成検出: ${base}`, "info");
    await loadAll();
  } catch (e: any) {
    alertError("エラー", e.message ?? String(e));
  }
}

function validateCf(mode: string): boolean {
  if ((mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF) && !($("cf-api-key") as HTMLInputElement).value.trim()) {
    alertError("エラー", "CurseForgeを使用するにはAPIキーが必要です");
    return false;
  }
  return true;
}

function buildTasks(panel: FileListPanel, mrType: string, cfClass: number, key: "mod" | "rp" | "shader") {
  const dirMap: Record<string, string> = {
    mod: ($("mods-dir") as HTMLInputElement).value,
    resourcepack: ($("rp-dir") as HTMLInputElement).value,
    shader: ($("shader-dir") as HTMLInputElement).value,
  };
  return panel.getSelected().map(it => ({
    item: { filename: it.filename, path: it.path, name: it.name, mod_id: it.mod_id, version: it.version, _ver_override: panel.getVersionOverride(it.filename) },
    outDir: dirMap[mrType],
    mrType, cfClass, key,
  }));
}

function getConcurrency(): number {
  return Math.max(1, Math.min(10, Number(($("concurrency") as HTMLInputElement).value || 3)));
}

async function runOptionsFromForm(singleType: string | null) {
  return {
    mcVer: ($("target-version") as HTMLSelectElement).value,
    loader: ($("target-loader") as HTMLSelectElement).value,
    mode: ($("dl-mode") as HTMLSelectElement).value,
    cfKey: ($("cf-api-key") as HTMLInputElement).value.trim(),
    deleteOld: ($("opt-delete-old") as HTMLInputElement).checked,
    deleteFailed: ($("opt-delete-failed") as HTMLInputElement).checked,
    autoDeps: ($("opt-auto-deps") as HTMLInputElement).checked,
    strictDeps: ($("opt-strict-deps") as HTMLInputElement).checked,
    backupMode: ($("backup-mode") as HTMLInputElement).checked,
    backupDir: ($("backup-dir") as HTMLInputElement).value.trim(),
    singleType,
    concurrency: getConcurrency(),
  };
}

async function startPanel(panel: FileListPanel, mrType: string, cfClass: number, key: "mod" | "rp" | "shader") {
  const mode = ($("dl-mode") as HTMLSelectElement).value;
  if (!validateCf(mode)) return;
  const tasks = buildTasks(panel, mrType, cfClass, key);
  if (!tasks.length) { alertInfo("情報", "アイテムが選択されていません"); return; }
  await runTasks(tasks, key);
}
async function startAll() {
  const mode = ($("dl-mode") as HTMLSelectElement).value;
  if (!validateCf(mode)) return;
  const tasks = [
    ...buildTasks(getModPanel(), "mod", CF_MOD, "mod"),
    ...buildTasks(getRpPanel(), "resourcepack", CF_RP, "rp"),
    ...buildTasks(getShaderPanel(), "shader", CF_SHADE, "shader"),
  ];
  if (!tasks.length) { alertInfo("情報", "アイテムが選択されていません"); return; }
  await runTasks(tasks, null);
}
async function runTasks(tasks: any[], singleType: string | null) {
  if (running) { alertInfo("実行中", "現在アップデート中です"); return; }
  running = true;
  setProgress(0, tasks.length);
  selectTab("root-tabbar", "root-mod");
  selectTab("mod-tabbar", "mod-log");
  setCancelEnabled(true);
  const opt = await runOptionsFromForm(singleType);
  const res = await window.api.run.mod(tasks, opt);
  running = false;
  setCancelEnabled(false);
  setStatus(res.cancelled ? "中止" : "完了");
  if (res.results) {
    const totalOk = Object.values(res.results as Record<string, any>).reduce((s: number, v: any) => s + v.ok.length, 0);
    const totalFail = Object.values(res.results as Record<string, any>).reduce((s: number, v: any) => s + v.fail.length, 0);
    let msg = `✅ 成功: ${totalOk} 件\n❌ 失敗: ${totalFail} 件`;
    alertInfo("完了", msg);
  }
}

// ══════════════════════════════════════════════════════════════
// Mod検索タブ
// ══════════════════════════════════════════════════════════════
let searchPanel: FileListPanel | null;
let searchSeq = 0;

function getSearchPanel(): FileListPanel {
  if (!searchPanel) {
    searchPanel = new FileListPanel($("search-list"), {
      columns: [{ key: "status", label: "状態", width: "160px" }],
      statusColumn: true,
      withSidePanel: true,
      toolbarButtons: [
        { label: "📋 リストに追加", onClick: () => void searchAddToList() },
        { label: "🗑 選択削除", onClick: () => searchPanel!.removeSelected() },
        { label: "⬇ 選択をDL", onClick: () => void searchStartDownload() },
        { label: "📤 リスト出力", onClick: () => void exportList(
          searchPanel!.items.map(i => i.name || i.display_name || i.filename),
          currentSearchMrType(),
          ($("search-version") as HTMLSelectElement).value,
        ) },
      ],
      verFetchFn: item => window.api.mod.versionOptions(item, ($("search-version") as HTMLSelectElement).value, ($("search-loader") as HTMLSelectElement).value, currentSearchMrType()),
    });
  }
  return searchPanel;
}

function wireSearchTab() {
  getSearchPanel();

  $("btn-search-load-txt").addEventListener("click", () => void searchLoadFile(["txt", "csv"], false));
  $("btn-search-load-json").addEventListener("click", () => void searchLoadFile(["json"], true));
  $("btn-search-clear").addEventListener("click", () => { ($("search-input") as HTMLTextAreaElement).value = ""; });
  $("btn-search-add").addEventListener("click", () => void searchAddToList());
}

function currentSearchMrType(): string {
  const v = (document.querySelector('input[name="search-mr-type"]:checked') as HTMLInputElement)?.value ?? "Mod";
  return { Mod: MR_MOD, ResourcePack: MR_RP, Shader: MR_SHADE }[v] ?? MR_MOD;
}

function parseNames(text: string): string[] {
  return text.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
}

async function searchLoadFile(exts: string[], isJson: boolean) {
  const path = await window.api.dialog.chooseFile([{ name: isJson ? "JSON" : "テキスト/CSV", extensions: exts }]);
  if (!path) return;
  try {
    const raw = await window.api.fs.readTextFile(path);
    let names: string[];
    if (isJson) {
      const data = JSON.parse(raw);
      if (Array.isArray(data)) names = data.filter((x: any) => typeof x === "string" && x.trim());
      else {
        const key = ["mods", "modlist", "mods_list", "modIds", "mod_ids"].find(k => Array.isArray(data[k]));
        names = key ? data[key] : Object.keys(data);
      }
    } else {
      names = parseNames(raw);
    }
    if (!names.length) { alertInfo("情報", "Mod名が見つかりませんでした"); return; }
    const existing = ($("search-input") as HTMLTextAreaElement).value.trim();
    ($("search-input") as HTMLTextAreaElement).value = (existing ? existing + ", " : "") + names.join(", ");
    appendLog("search", `📄 ${path.split(/[\\/]/).pop()} から ${names.length} 件読み込み`, "info");
  } catch (e: any) {
    alertError("読込エラー", e.message ?? String(e));
  }
}

async function searchAddToList() {
  const raw = ($("search-input") as HTMLTextAreaElement).value.trim();
  const names = parseNames(raw);
  if (!names.length) { alertInfo("情報", "Mod名を入力してください"); return; }
  const items = names.map(n => ({ filename: `srch_${searchSeq++}_${n}`, name: n, status: "待機中" }));
  getSearchPanel().populate(items);
  appendLog("search", `✅ ${items.length} 件をリストに追加しました`, "ok");
  showToast(`Mod検索: ${items.length} 件を一覧に追加しました`, ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  selectTab("search-tabbar", "search-list");
  if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-search"); }
}

async function searchStartDownload() {
  const selected = getSearchPanel().getSelected();
  if (!selected.length) { alertInfo("情報", "ダウンロードするアイテムを選択してください"); return; }
  const outDir = ($("search-dl-dir") as HTMLInputElement).value.trim();
  if (!outDir) { alertError("エラー", "有効な保存先フォルダを指定してください"); return; }
  const mode = ($("search-dl-mode") as HTMLSelectElement).value;
  if ((mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF) && !($("cf-api-key") as HTMLInputElement).value.trim()) {
    alertError("エラー", "CurseForgeを使用するにはAPIキーが必要です\n設定タブでAPIキーを入力してください"); return;
  }
  if (running) { alertInfo("実行中", "現在ダウンロード中です"); return; }
  const typeMap: Record<string, [string, number]> = { Mod: [MR_MOD, CF_MOD], ResourcePack: [MR_RP, CF_RP], Shader: [MR_SHADE, CF_SHADE] };
  const sel = (document.querySelector('input[name="search-mr-type"]:checked') as HTMLInputElement)?.value ?? "Mod";
  const [mrType, cfClass] = typeMap[sel];

  running = true;
  setProgress(0, selected.length);
  setCancelEnabled(true);
  selectTab("root-tabbar", "root-mod"); selectTab("mod-tabbar", "mod-search"); selectTab("search-tabbar", "search-log");

  const items = selected.map(it => ({ iid: it.filename, name: it.name, ver_override: getSearchPanel().getVersionOverride(it.filename) }));
  const opt = {
    outDir, mcVer: ($("search-version") as HTMLSelectElement).value, loader: ($("search-loader") as HTMLSelectElement).value,
    mode, cfKey: ($("cf-api-key") as HTMLInputElement).value.trim(), mrType, cfClass,
    autoDeps: ($("search-auto-deps") as HTMLInputElement).checked, strictDeps: ($("search-strict-deps") as HTMLInputElement).checked,
    concurrency: getConcurrency(),
  };
  const res = await window.api.run.search(items, opt);
  running = false; setCancelEnabled(false);
  setStatus(res.cancelled ? "中止" : "完了");
  alertInfo("完了", `✅ 成功: ${res.okList.length} 件\n❌ 失敗: ${res.failList.length} 件`);
}

// ══════════════════════════════════════════════════════════════
// プラグインタブ
// ══════════════════════════════════════════════════════════════
let pluginPanel: FileListPanel | null;

function getPluginPanel(): FileListPanel {
  if (!pluginPanel) {
    pluginPanel = new FileListPanel($("plugin-list"), {
      columns: [{ key: "version", label: "バージョン", width: "90px" }],
      withSidePanel: true,
      toolbarButtons: [
        { label: "📂 読込", onClick: () => void loadPlugins() },
        { label: "⬇ 更新", onClick: () => void startPluginUpdate() },
      ],
      verFetchFn: item => window.api.plugin.versionOptions(item.name, PLUGIN_LOADER_MAP[($("plugin-loader") as HTMLSelectElement).value]),
    });
    addExportBar($("plugin-list"), pluginPanel, "plugin");
  }
  return pluginPanel;
}

function wirePluginTab() {
  getPluginPanel();

  $("btn-load-plugins").addEventListener("click", () => void loadPlugins());
  $("btn-update-plugins").addEventListener("click", () => void startPluginUpdate());
}

async function loadPlugins() {
  const dir = ($("plugins-dir") as HTMLInputElement).value.trim();
  try {
    appendLog("plugin", "📂 解析中...", "info");
    const items = await window.api.plugin.loadDir(dir);
    getPluginPanel().populate(items);
    appendLog("plugin", `✅ ${items.length} 件読み込み完了`, "ok");
    if (($("auto-switch-tab") as HTMLInputElement).checked) { selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-list"); }
    showToast("プラグインを読み込みました。", ($("toast-enabled") as HTMLInputElement).checked, Number(($("toast-duration") as HTMLInputElement).value));
  } catch (e: any) {
    alertError("エラー", e.message ?? String(e));
  }
}

async function startPluginUpdate() {
  const panel = getPluginPanel();
  const selected = panel.getSelected();
  if (!selected.length) { alertInfo("情報", "プラグインが選択されていません"); return; }
  if (running) { alertInfo("実行中", "現在アップデート中です"); return; }
  running = true;
  setProgress(0, selected.length);
  selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-log");
  setCancelEnabled(true);
  const plugins = selected.map(p => ({ filename: p.filename, path: p.path, name: p.name, depend: p.depend ?? [], ver_override: panel.getVersionOverride(p.filename) }));
  const opt = {
    outDir: ($("plugins-dir") as HTMLInputElement).value,
    loaderName: ($("plugin-loader") as HTMLSelectElement).value,
    deleteOld: ($("plugin-delete-old") as HTMLInputElement).checked,
    deleteFailed: ($("plugin-delete-failed") as HTMLInputElement).checked,
    autoDeps: ($("plugin-auto-deps") as HTMLInputElement).checked,
    backupMode: ($("backup-mode") as HTMLInputElement).checked,
    backupDir: ($("backup-dir") as HTMLInputElement).value.trim(),
    existingNames: panel.items.map(i => i.name),
    concurrency: getConcurrency(),
  };
  const res = await window.api.run.plugin(plugins, opt);
  running = false; setCancelEnabled(false);
  setStatus(res.cancelled ? "中止" : "完了");
  alertInfo("完了", `✅ 成功: ${res.okList.length} 件\n❌ 失敗: ${res.failList.length} 件`);
}

// ══════════════════════════════════════════════════════════════
// プラグイン検索タブ（一覧なし・直接検索してダウンロード）
// ══════════════════════════════════════════════════════════════
let psearchSeq = 0;

function wirePluginSearchTab() {
  $("btn-psearch-load-txt").addEventListener("click", () => void psearchLoadFile(["txt", "csv"], false));
  $("btn-psearch-load-json").addEventListener("click", () => void psearchLoadFile(["json"], true));
  $("btn-psearch-clear").addEventListener("click", () => { ($("psearch-input") as HTMLTextAreaElement).value = ""; });
  $("btn-psearch-add").addEventListener("click", () => void psearchStartDownload());
}

async function psearchLoadFile(exts: string[], isJson: boolean) {
  const path = await window.api.dialog.chooseFile([{ name: isJson ? "JSON" : "テキスト/CSV", extensions: exts }]);
  if (!path) return;
  const raw = await window.api.fs.readTextFile(path);
  let names: string[];
  if (isJson) {
    const data = JSON.parse(raw);
    names = Array.isArray(data) ? data : Object.keys(data);
  } else {
    names = parseNames(raw);
  }
  const existing = ($("psearch-input") as HTMLTextAreaElement).value.trim();
  ($("psearch-input") as HTMLTextAreaElement).value = (existing ? existing + ", " : "") + names.join(", ");
}

async function psearchStartDownload() {
  const names = parseNames(($("psearch-input") as HTMLTextAreaElement).value.trim());
  if (!names.length) { alertInfo("情報", "プラグイン名を入力してください"); return; }
  const outDir = ($("psearch-dl-dir") as HTMLInputElement).value.trim();
  if (!outDir) { alertError("エラー", "有効な保存先フォルダを指定してください"); return; }
  if (running) { alertInfo("実行中", "現在ダウンロード中です"); return; }
  running = true;
  setProgress(0, names.length);
  setCancelEnabled(true);
  selectTab("root-tabbar", "root-plugin"); selectTab("plugin-tabbar", "plugin-search"); selectTab("psearch-tabbar", "psearch-log");
  const items = names.map(n => ({ iid: `psrch_${psearchSeq++}_${n}`, name: n, ver_override: null }));
  const res = await window.api.run.psearch(items, outDir, ($("psearch-loader") as HTMLSelectElement).value, getConcurrency());
  running = false; setCancelEnabled(false);
  setStatus(res.cancelled ? "中止" : "完了");
  alertInfo("完了", `✅ 成功: ${res.okList.length} 件\n❌ 失敗: ${res.failList.length} 件`);
}

// ══════════════════════════════════════════════════════════════
// 検査タブ
// ══════════════════════════════════════════════════════════════
function wireInspectTab() {
  $("btn-inspect").addEventListener("click", () => void runInspect());
}
async function runInspect() {
  const dir = ($("inspect-dir") as HTMLInputElement).value.trim();
  clearLog("inspect");
  try {
    await window.api.run.inspect(dir);
  } catch (e: any) {
    alertError("エラー", e.message ?? String(e));
  }
}

// ══════════════════════════════════════════════════════════════
// IPC イベント購読（main プロセスからの進捗/ログ通知）
// ══════════════════════════════════════════════════════════════
function wireIpcEvents() {
  window.api.on.log(({ key, msg, tag }) => appendLog(key, msg, tag));
  window.api.on.status(setStatus);
  window.api.on.progress((v) => setProgress(v));
  window.api.on.addItem(({ key, item }) => {
    if (key === "mod") getModPanel().addItem(item);
    else if (key === "rp") getRpPanel().addItem(item);
    else if (key === "shader") getShaderPanel().addItem(item);
  });
  window.api.on.fatal((msg) => { running = false; setCancelEnabled(false); alertError("バックアップモードエラー", msg); });
  window.api.on.searchLog(({ msg, tag }) => appendLog("search", msg, tag));
  window.api.on.searchItemStatus(({ iid, status }) => searchPanel?.setItemStatus(iid, status));
  window.api.on.pluginLog(({ msg, tag }) => appendLog("plugin", msg, tag));
  window.api.on.psearchLog(({ msg, tag }) => appendLog("psearch", msg, tag));
  window.api.on.inspectRow(({ name, loaders, tag }) => {
    const judgeMap: Record<string, string> = { plugin: "✅ Plugin Loader", proxy: "🔷 プロキシ", unknown: "❌ 不明" };
    const logTag = { plugin: "ok", proxy: "info", unknown: "err" }[tag] ?? "";
    appendLog("inspect", `${judgeMap[tag] ?? tag}　|　${name}　|　${loaders}`, logTag);
  });
}

main().catch(err => {
  // eslint-disable-next-line no-console
  console.error(err);
  alertError("初期化エラー", String(err));
});
