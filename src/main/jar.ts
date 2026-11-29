import * as fs from "fs";
import * as path from "path";
import { JarMeta, PluginMeta } from "../shared/constants";
import { openZip, ZipLike } from "./zipfast";

// ── 共通ヘルパー ───────────────────────────────────────────
// ※ JS の String.split("=", 2) は Python と違い「残りを捨てる」ため、値に "=" や ":" を含むと
//   途切れてしまう。最初の区切りだけで分割する自前関数を使う。
function splitFirst(line: string, sep: string): [string, string] | null {
  const i = line.indexOf(sep);
  if (i < 0) return null;
  return [line.slice(0, i).trim(), line.slice(i + sep.length).trim()];
}

/** "abc" # comment / 'abc' / abc # comment → abc */
function scalar(v: string): string {
  const m = v.match(/^(["'])(.*?)\1/);
  if (m) return m[2];
  return v.replace(/\s+#.*$/, "").trim();
}

function readJson(zip: ZipLike, entryName: string): any | null {
  const data = zip.read(entryName);
  if (!data) return null;
  return JSON.parse(data.toString("utf-8").replace(/^\uFEFF/, ""));
}

// ── 解析結果のキャッシュ ───────────────────────────────────
// 同じファイル（パス・サイズ・更新日時が同じ）を何度も解析しない。
// 更新処理の前後・依存Modの確認・健全性チェックで同じ jar を繰り返し読むため、2回目以降はほぼ0秒になる。
const CACHE_LIMIT = 4000;
function fileKey(p: string): string | null {
  try {
    const st = fs.statSync(p);
    return `${p}|${st.size}|${st.mtimeMs}`;
  } catch {
    return null;
  }
}
function remember<T>(cache: Map<string, T>, key: string | null, value: T): T {
  if (key) {
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, value);
  }
  return value;
}
const modMetaCache = new Map<string, JarMeta>();
const pluginMetaCache = new Map<string, PluginMeta>();

// ══════════════════════════════════════════════════════════════
// Mod JAR 解析（mod_updater.py: read_jar_meta の移植）
// ══════════════════════════════════════════════════════════════
export function readJarMeta(jarPath: string): JarMeta {
  const key = fileKey(jarPath);
  const hit = key ? modMetaCache.get(key) : undefined;
  if (hit) return { ...hit };
  return { ...remember(modMetaCache, key, parseJarMeta(jarPath)) };
}

function parseJarMeta(jarPath: string): JarMeta {
  const filename = path.basename(jarPath);
  const info: JarMeta = { filename, path: jarPath, name: filename, mod_id: "", version: "", loader: "不明" };
  let zip: ZipLike | null = null;
  try {
    zip = openZip(jarPath);

    // Fabric
    const fabric = readJson(zip, "fabric.mod.json");
    if (fabric) {
      info.mod_id = String(fabric.id ?? "");
      info.name = typeof fabric.name === "string" && fabric.name ? fabric.name : info.filename;
      info.version = String(fabric.version ?? "");
      info.loader = "fabric";
      return info;
    }

    // Quilt（id/name/version は quilt_loader 配下にある）
    const quilt = readJson(zip, "quilt.mod.json");
    if (quilt) {
      const q = quilt.quilt_loader ?? {};
      info.mod_id = String(q.id ?? "");
      info.name = q.metadata?.name || info.filename;
      info.version = String(q.version ?? "");
      info.loader = "quilt";
      return info;
    }

    // Forge / NeoForge (mods.toml)
    for (const meta of ["META-INF/mods.toml", "META-INF/neoforge.mods.toml"]) {
      const data = zip.read(meta);
      if (!data) continue;
      info.loader = meta.includes("neoforge") ? "neoforge" : "forge";
      // 最初の [[mods]] テーブルだけを読む。
      // 以前は以降の全行を対象にしていたため、[[dependencies.xxx]] 内の modId / versionRange で
      // mod_id や version が上書きされていた。
      let tables = 0;
      let inFirstMod = false;
      for (const rawLine of data.toString("utf-8").split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        if (line.startsWith("[")) {
          if (line.startsWith("[[mods]]")) { tables++; inFirstMod = tables === 1; }
          else inFirstMod = false;
          continue;
        }
        if (!inFirstMod) continue;
        const kv = splitFirst(line, "=");
        if (!kv) continue;
        const [k, v] = kv;
        if (k === "modId") info.mod_id = scalar(v);
        else if (k === "displayName") info.name = scalar(v) || info.name;
        else if (k === "version") {
          const val = scalar(v);
          if (!val.startsWith("$")) info.version = val;
        }
      }
      return info;
    }

    // 旧Forge (1.12 以前): mcmod.info
    const legacy = readJson(zip, "mcmod.info");
    if (legacy) {
      const m0 = Array.isArray(legacy) ? legacy[0] : (legacy.modList?.[0] ?? legacy);
      if (m0) {
        info.mod_id = String(m0.modid ?? "");
        info.name = m0.name || info.filename;
        info.version = String(m0.version ?? "");
        info.loader = "forge";
      }
      return info;
    }
  } catch {
    // 解析失敗時はファイル名だけの info を返す（呼び出し元でフォールバック）
  } finally {
    zip?.close();
  }
  return info;
}

// ══════════════════════════════════════════════════════════════
// Plugin JAR 解析（plugin_updater.py: read_jar_meta / clean_plugin_name の移植）
// ══════════════════════════════════════════════════════════════
export function cleanPluginName(raw: string): string {
  let n = raw.replace(/[-_]v?\d+[.\d]*[a-zA-Z-]*$/i, "");
  n = n.replace(/[-_](velocity|bukkit|paper|spigot|bungee|fabric|forge|folia)$/i, "");
  n = n.trim().replace(/^[-_ ]+|[-_ ]+$/g, "");
  return n || raw;
}

/** plugin.yml のうち、必要なトップレベルのキーだけを読む簡易パーサ */
function parsePluginYml(raw: string) {
  const out = { name: "", version: "", depend: [] as string[], folia: false };
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // インデントされた行はネストしたキー（commands: 配下の name など）なので無視する
    if (!line || /^\s/.test(line) || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    const val = m[2].trim();
    if (key === "name") out.name = scalar(val);
    else if (key === "version") out.version = scalar(val);
    else if (key === "folia-supported") out.folia = scalar(val).toLowerCase() === "true";
    else if (key === "depend" || key === "depends") {
      if (val.startsWith("[")) {
        out.depend.push(...val.replace(/^\[|\]\s*(#.*)?$/g, "").split(",").map(s => scalar(s.trim())).filter(Boolean));
      } else if (val === "") {
        // ブロック形式:  depend:\n  - Vault\n  - ProtocolLib
        while (i + 1 < lines.length) {
          const item = lines[i + 1].match(/^\s*-\s*(.+?)\s*$/);
          if (!item) break;
          out.depend.push(scalar(item[1]));
          i++;
        }
      } else {
        out.depend.push(scalar(val));
      }
    }
  }
  return out;
}

export function readPluginJarMeta(jarPath: string): PluginMeta {
  const key = fileKey(jarPath);
  const hit = key ? pluginMetaCache.get(key) : undefined;
  const info = hit ?? remember(pluginMetaCache, key, parsePluginJarMeta(jarPath));
  return { ...info, depend: [...info.depend] };
}

function parsePluginJarMeta(jarPath: string): PluginMeta {
  const fname = path.basename(jarPath);
  const baseName = cleanPluginName(fname.replace(/\.jar$/i, ""));
  const info: PluginMeta = { filename: fname, path: jarPath, name: baseName, version: "", depend: [], loader: "unknown" };
  let zip: ZipLike | null = null;
  try {
    zip = openZip(jarPath);

    const velocity = readJson(zip, "velocity-plugin.json");
    if (velocity) {
      info.name = velocity.name || velocity.id || baseName;
      info.version = velocity.version ?? "";
      info.depend = Object.keys(velocity.dependencies ?? {});
      info.loader = "velocity";
      return info;
    }

    if (zip.has("sponge_plugins.json")) {
      try {
        const d = readJson(zip, "sponge_plugins.json");
        const plugins = Array.isArray(d) ? d : (d.plugins ?? [d]);
        if (plugins.length) {
          const p0 = plugins[0];
          info.name = p0.name || p0.id || baseName;
          info.version = p0.version ?? "";
        }
      } catch { /* ignore */ }
      info.loader = "sponge";
      return info;
    }

    const yml = ["plugin.yml", "paper-plugin.yml", "bungee.yml"].find(n => zip!.has(n));
    if (yml) {
      const p = parsePluginYml(zip.read(yml)!.toString("utf-8"));
      if (p.name) info.name = p.name;
      info.version = p.version;
      info.depend = p.depend;
      if (yml === "bungee.yml") info.loader = "bungeecord_waterfall";
      else if (yml === "paper-plugin.yml") info.loader = "paper_folia";
      else info.loader = "bukkit_spigot_paper" + (p.folia ? "+folia" : "");
    }
  } catch {
    // ZIPの読み込み失敗時はファイル名から推測したinfoを返す
  } finally {
    zip?.close();
  }
  return info;
}
