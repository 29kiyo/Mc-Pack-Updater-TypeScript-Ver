import * as path from "path";
import AdmZip = require("adm-zip");
import { JarMeta, PluginMeta } from "../shared/constants";

// ══════════════════════════════════════════════════════════════
// Mod JAR 解析（mod_updater.py: read_jar_meta の移植）
// ══════════════════════════════════════════════════════════════
export function readJarMeta(jarPath: string): JarMeta {
  const filename = path.basename(jarPath);
  const info: JarMeta = { filename, path: jarPath, name: filename, mod_id: "", version: "", loader: "不明" };
  try {
    const zip = new AdmZip(jarPath);
    const names = zip.getEntries().map(e => e.entryName);

    for (const meta of ["fabric.mod.json", "quilt.mod.json"]) {
      if (names.includes(meta)) {
        const entry = zip.getEntry(meta)!;
        const d = JSON.parse(entry.getData().toString("utf-8"));
        info.mod_id = d.id ?? "";
        info.name = d.name ?? info.filename;
        info.version = d.version ?? "";
        info.loader = meta.startsWith("quilt") ? "quilt" : "fabric";
        return info;
      }
    }
    for (const meta of ["META-INF/mods.toml", "META-INF/neoforge.mods.toml"]) {
      if (names.includes(meta)) {
        const entry = zip.getEntry(meta)!;
        const raw = entry.getData().toString("utf-8");
        info.loader = meta.includes("neoforge") ? "neoforge" : "forge";
        let inMods = false;
        for (let line of raw.split(/\r?\n/)) {
          line = line.trim();
          if (line.startsWith("[[mods]]")) inMods = true;
          if (inMods) {
            if (line.startsWith("modId")) {
              info.mod_id = line.split("=", 2)[1]?.trim().replace(/^"|"$/g, "") ?? "";
            } else if (line.startsWith("displayName")) {
              info.name = line.split("=", 2)[1]?.trim().replace(/^"|"$/g, "") ?? info.name;
            } else if (line.startsWith("version")) {
              const v = line.split("=", 2)[1]?.trim().replace(/^"|"$/g, "") ?? "";
              if (!v.startsWith("$")) info.version = v;
            }
          }
        }
        return info;
      }
    }
  } catch {
    // 解析失敗時は空の info を返す（呼び出し元でフォールバック）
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

export function readPluginJarMeta(jarPath: string): PluginMeta {
  const fname = path.basename(jarPath);
  const baseName = cleanPluginName(fname.replace(/\.jar$/i, ""));
  const info: PluginMeta = { filename: fname, path: jarPath, name: baseName, version: "", depend: [], loader: "unknown" };
  try {
    const zip = new AdmZip(jarPath);
    const names = zip.getEntries().map(e => e.entryName);

    if (names.includes("velocity-plugin.json")) {
      const d = JSON.parse(zip.getEntry("velocity-plugin.json")!.getData().toString("utf-8"));
      info.name = d.name || d.id || baseName;
      info.version = d.version ?? "";
      info.depend = Object.keys(d.dependencies ?? {});
      info.loader = "velocity";
      return info;
    }
    if (names.includes("sponge_plugins.json")) {
      try {
        const d = JSON.parse(zip.getEntry("sponge_plugins.json")!.getData().toString("utf-8"));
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
    const yml = ["plugin.yml", "paper-plugin.yml", "bungee.yml"].find(n => names.includes(n));
    if (yml) {
      const raw = zip.getEntry(yml)!.getData().toString("utf-8");
      let foliaSupported = false;
      for (let line of raw.split(/\r?\n/)) {
        line = line.trim();
        if (line.startsWith("name:")) {
          info.name = line.split(":", 2)[1]?.trim().replace(/^['"]|['"]$/g, "") ?? info.name;
        } else if (line.startsWith("version:")) {
          info.version = line.split(":", 2)[1]?.trim().replace(/^['"]|['"]$/g, "") ?? "";
        } else if (line.startsWith("depend:")) {
          const ds = line.split(":", 2)[1]?.trim().replace(/^\[|\]$/g, "") ?? "";
          info.depend = ds.split(",").map(d => d.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
        } else if (line.startsWith("folia-supported:")) {
          foliaSupported = (line.split(":", 2)[1]?.trim().toLowerCase() === "true");
        }
      }
      if (yml === "bungee.yml") info.loader = "bungeecord_waterfall";
      else if (yml === "paper-plugin.yml") info.loader = "paper_folia";
      else info.loader = "bukkit_spigot_paper" + (foliaSupported ? "+folia" : "");
    }
  } catch {
    // ZIPの読み込み失敗時はファイル名から推測したinfoを返す
  }
  return info;
}
