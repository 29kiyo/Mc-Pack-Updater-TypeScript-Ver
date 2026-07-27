// ══════════════════════════════════════════════════════════════
// mod_updater.py / plugin_updater.py の定数を忠実に移植
// ══════════════════════════════════════════════════════════════

export const MODRINTH_API = "https://api.modrinth.com/v2";
export const CURSEFORGE_API = "https://api.curseforge.com/v1";

export const MC_VERSIONS_FALLBACK = [
  "1.21.4", "1.21.3", "1.21.1", "1.21", "1.20.6", "1.20.4", "1.20.2", "1.20.1", "1.20",
  "1.19.4", "1.19.3", "1.19.2", "1.19.1", "1.19", "1.18.2", "1.18.1", "1.18",
  "1.17.1", "1.17", "1.16.5", "1.16.4", "1.16.3", "1.16.2", "1.16.1", "1.15.2", "1.12.2",
];

export const LOADERS = ["fabric", "forge", "neoforge"] as const;
export type Loader = typeof LOADERS[number];

export const DL_BOTH = "両方（Modrinth優先）";
export const DL_CF_FIRST = "両方（CurseForge優先）";
export const DL_MR = "Modrinthのみ";
export const DL_CF = "CurseForgeのみ";
export const DL_MODES = [DL_BOTH, DL_CF_FIRST, DL_MR, DL_CF];

export const CF_LOADER: Record<string, number> = { forge: 1, fabric: 4, neoforge: 6 };
export const CF_GAME = 432, CF_MOD = 6, CF_RP = 12, CF_SHADE = 6552;
export const MR_MOD = "mod", MR_RP = "resourcepack", MR_SHADE = "shader";

export type MrType = typeof MR_MOD | typeof MR_RP | typeof MR_SHADE;

// ── プラグインローダー選択肢 (表示名, Modrinth loaders) ──
export const PLUGIN_LOADERS: Array<[string, string[]]> = [
  ["すべて（自動）", ["spigot", "bukkit", "paper", "purpur", "sponge", "bungeecord", "bungee", "waterfall", "velocity"]],
  ["Plugin Loader（すべて）", ["spigot", "bukkit", "paper", "purpur", "folia", "sponge"]],
  ["プロキシ（すべて）", ["bungeecord", "bungee", "waterfall", "velocity"]],
  ["Spigot / Bukkit", ["spigot", "bukkit"]],
  ["Paper / Purpur", ["paper", "purpur"]],
  ["Spigot / Paper", ["spigot", "paper"]],
  ["Bukkit", ["bukkit"]],
  ["Folia", ["folia"]],
  ["Paper", ["paper"]],
  ["Purpur", ["purpur"]],
  ["Spigot", ["spigot"]],
  ["Sponge", ["sponge"]],
  ["BungeeCord", ["bungeecord", "bungee", "waterfall"]],
  ["Velocity", ["velocity"]],
  ["Waterfall", ["waterfall", "bungeecord"]],
];
export const PLUGIN_LOADER_NAMES = PLUGIN_LOADERS.map(e => e[0]);
export const PLUGIN_LOADER_MAP: Record<string, string[]> = Object.fromEntries(PLUGIN_LOADERS);

export interface ThemeColors {
  BG: string; BG2: string; BG3: string;
  FG: string; ACC: string;
  GRN: string; RED: string; YEL: string;
  LOG: string; SEL: string; SEL_FG: string;
  BTN_FG: string; BTN_ACT: string; BTN_DIS: string;
  TREE_SEL: string; ROW_ODD: string;
  ICON: string;
}

export const THEMES: Record<"light" | "dark", ThemeColors> = {
  light: {
    BG: "#f4f4f0", BG2: "#e8e8e3", BG3: "#d0d0c8",
    FG: "#1e1e1e", ACC: "#1d4ed8",
    GRN: "#15803d", RED: "#dc2626", YEL: "#92400e",
    LOG: "#ffffff", SEL: "#bfdbfe", SEL_FG: "#1e1e1e",
    BTN_FG: "#ffffff", BTN_ACT: "#3b82f6", BTN_DIS: "#d0d0c8",
    TREE_SEL: "#bfdbfe", ROW_ODD: "#f0f0eb",
    ICON: "🌙",
  },
  dark: {
    BG: "#1e1e2e", BG2: "#2a2a3e", BG3: "#45475a",
    FG: "#cdd6f4", ACC: "#89b4fa",
    GRN: "#a6e3a1", RED: "#f38ba8", YEL: "#f9e2af",
    LOG: "#181825", SEL: "#313244", SEL_FG: "#cdd6f4",
    BTN_FG: "#1e1e2e", BTN_ACT: "#74c7ec", BTN_DIS: "#45475a",
    TREE_SEL: "#45475a", ROW_ODD: "#252535",
    ICON: "☀️",
  },
};

export type ThemeName = "light" | "dark";

// ── 設定ファイルのスキーマ（旧: ~/.mc_pack_updater_config.json 互換） ──
export interface AppConfig {
  profile_dir?: string;
  mods_dir?: string;
  rp_dir?: string;
  shader_dir?: string;
  target_version?: string;
  target_loader?: string;
  cf_api_key?: string;
  dl_mode?: string;
  delete_old?: boolean;
  delete_failed?: boolean;
  auto_deps?: boolean;
  strict_deps?: boolean;
  auto_switch_tab?: boolean;
  toast_enabled?: boolean;
  toast_duration?: number;
  backup_mode?: boolean;
  backup_dir?: string;
  theme?: ThemeName;
  search_dl_dir?: string;
  search_version?: string;
  search_loader?: string;
  search_dl_mode?: string;
  search_auto_deps?: boolean;
  search_strict_deps?: boolean;
  plugins_dir?: string;
  plugin_delete_old?: boolean;
  plugin_delete_failed?: boolean;
  plugin_auto_deps?: boolean;
  plugin_loader?: string;
  concurrency?: number;
  window_bounds?: { width: number; height: number; x?: number; y?: number };
  [key: string]: unknown;
}

export const DEFAULT_CONFIG: AppConfig = {
  profile_dir: "", mods_dir: "", rp_dir: "", shader_dir: "",
  target_version: "1.21.4", target_loader: "fabric",
  cf_api_key: "", dl_mode: DL_BOTH,
  delete_old: false, delete_failed: false, auto_deps: true, strict_deps: false,
  auto_switch_tab: true, toast_enabled: true, toast_duration: 3,
  backup_mode: false, backup_dir: "", theme: "light",
  search_dl_dir: "", search_version: "1.21.4", search_loader: "fabric",
  search_dl_mode: DL_BOTH, search_auto_deps: true, search_strict_deps: false,
  plugins_dir: "", plugin_delete_old: false, plugin_delete_failed: false,
  plugin_auto_deps: true, plugin_loader: "すべて（自動）",
  concurrency: 3,
};

export interface JarMeta {
  filename: string;
  path: string;
  name: string;
  display_name?: string;
  mod_id: string;
  version: string;
  loader: string;
}

export interface PluginMeta {
  filename: string;
  path: string;
  name: string;
  version: string;
  depend: string[];
  loader: string;
}

export interface FileItem {
  filename: string;
  path: string;
  name: string;
  display_name?: string;
  mod_id?: string;
  version?: string;
  loader?: string;
}

export type LogTag = "" | "ok" | "err" | "info" | "warn";
export type LogKey = "sys" | "mod" | "rp" | "shader" | "plugin" | "search" | "psearch";
