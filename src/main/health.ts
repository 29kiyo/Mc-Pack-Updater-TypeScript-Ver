import * as fs from "fs";
import * as path from "path";
import { openZip, openZipBuffer, ZipLike } from "./zipfast";

// ══════════════════════════════════════════════════════════════
// Mod の健全性チェック
//  起動クラッシュの典型的な原因を、mods フォルダを読むだけで検出する（ファイルは一切変更しない）
//   - 同じ Mod が複数入っている
//   - 前提 Mod が足りない
//   - ローダー違いの Mod が混ざっている
//   - Minecraft のバージョンに対応していない可能性がある
//   - 壊れている / Mod として読めない jar
// ══════════════════════════════════════════════════════════════
export interface HealthIssue {
  severity: "error" | "warn";
  kind: "duplicate" | "missing-dependency" | "loader-mismatch" | "mc-version" | "unreadable";
  file: string;
  message: string;
}
export interface HealthReport { dir: string; scanned: number; issues: HealthIssue[]; }

type Req = { id: string; range?: string };
interface Parsed {
  loaders: Set<string>;
  primaryIds: string[];
  provided: string[];
  req: Map<string, Req[]>;
  mc: Map<string, string | string[] | null>;
}

const BUILTIN_IDS = new Set([
  "minecraft", "java", "fabricloader", "fabric-loader", "quilt_loader", "quilt-loader", "forge", "neoforge", "javafml", "lowcodefml",
]);

const lc = (s: unknown) => String(s ?? "").toLowerCase();

function tomlScalar(v: string): string {
  const m = v.match(/^(["'])(.*?)\1/);
  return m ? m[2] : v.replace(/\s+#.*$/, "").trim();
}

/** mods.toml から「定義している Mod ID」「必須の依存」「Minecraft の要求範囲」を取り出す */
function parseToml(text: string, isNeo: boolean): { ids: string[]; req: Req[]; mc: string | null } {
  const ids: string[] = [];
  const req: Req[] = [];
  let mc: string | null = null;
  let section: "mods" | "dep" | "" = "";
  let cur: Record<string, string> = {};
  const flush = () => {
    if (section === "dep" && cur.modId) {
      const id = lc(cur.modId);
      const mandatory = cur.mandatory !== undefined ? lc(cur.mandatory) === "true" : undefined;
      const type = cur.type !== undefined ? lc(cur.type) : undefined;
      // Forge: mandatory=true / NeoForge: type="required"（省略時は required）
      const required = mandatory !== undefined ? mandatory : type !== undefined ? type === "required" : isNeo;
      if (id === "minecraft") { if (cur.versionRange) mc = cur.versionRange; }
      else if (required && !BUILTIN_IDS.has(id)) req.push({ id, range: cur.versionRange });
    }
    cur = {};
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
      flush();
      if (line.startsWith("[[mods]]")) section = "mods";
      else if (/^\[\[dependencies\./.test(line)) section = "dep";
      else section = "";
      continue;
    }
    const i = line.indexOf("=");
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = tomlScalar(line.slice(i + 1).trim());
    if (section === "mods" && k === "modId") ids.push(lc(v));
    else if (section === "dep") cur[k] = v;
  }
  flush();
  return { ids, req, mc };
}

function parseJar(zip: ZipLike, depth: number): Parsed {
  const out: Parsed = { loaders: new Set(), primaryIds: [], provided: [], req: new Map(), mc: new Map() };
  const readText = (name: string): string | null => zip.read(name)?.toString("utf-8").replace(/^\uFEFF/, "") ?? null;
  const addNested = (buf: Buffer | null) => {
    if (!buf || depth >= 2) return;
    let sub: ZipLike | null = null;
    try {
      sub = openZipBuffer(buf);
      const n = parseJar(sub, depth + 1);
      out.provided.push(...n.primaryIds, ...n.provided);
    } catch { /* 読めない jar-in-jar は無視 */ } finally { sub?.close(); }
  };

  const fabricText = readText("fabric.mod.json");
  if (fabricText !== null) {
    try {
      const d = JSON.parse(fabricText);
      out.loaders.add("fabric");
      if (d.id) out.primaryIds.push(lc(d.id));
      for (const p of d.provides ?? []) out.provided.push(lc(typeof p === "string" ? p : p?.id));
      const reqs: Req[] = [];
      for (const [id, range] of Object.entries<any>(d.depends ?? {})) {
        const key = lc(id);
        if (key === "minecraft") { out.mc.set("fabric", range as string | string[]); continue; }
        if (BUILTIN_IDS.has(key)) continue;
        reqs.push({ id: key, range: Array.isArray(range) ? range.join(" || ") : String(range) });
      }
      out.req.set("fabric", reqs);
      for (const j of d.jars ?? []) {
        if (j?.file) addNested(zip.read(j.file));
      }
    } catch { /* 壊れた fabric.mod.json は読めないものとして扱う */ }
  }

  const quiltText = readText("quilt.mod.json");
  if (quiltText !== null) {
    try {
      const d = JSON.parse(quiltText);
      const q = d.quilt_loader ?? {};
      out.loaders.add("quilt");
      if (q.id) out.primaryIds.push(lc(q.id));
      for (const p of q.provides ?? []) out.provided.push(lc(typeof p === "string" ? p : p?.id));
      const reqs: Req[] = [];
      for (const dep of q.depends ?? []) {
        const id = lc(typeof dep === "string" ? dep : dep?.id);
        if (!id || BUILTIN_IDS.has(id) || id === "minecraft" || (typeof dep === "object" && dep?.optional)) continue;
        reqs.push({ id });
      }
      out.req.set("quilt", reqs);
      for (const j of Object.values<any>(q.jars ?? {})) {
        if (typeof j === "string") addNested(zip.read(j));
      }
    } catch { /* ignore */ }
  }

  for (const [entry, loader] of [["META-INF/mods.toml", "forge"], ["META-INF/neoforge.mods.toml", "neoforge"]] as const) {
    const data = zip.read(entry);
    if (!data) continue;
    const t = parseToml(data.toString("utf-8"), loader === "neoforge");
    out.loaders.add(loader);
    out.primaryIds.push(...t.ids);
    out.req.set(loader, t.req);
    out.mc.set(loader, t.mc);
  }
  if (out.loaders.has("forge") || out.loaders.has("neoforge")) {
    for (const name of zip.names()) {
      if (/^META-INF\/jarjar\/.+\.jar$/i.test(name)) addNested(zip.read(name));
    }
  }

  if (!out.loaders.size) {
    const legacyText = readText("mcmod.info");
    if (legacyText !== null) {
      try {
        const d = JSON.parse(legacyText);
        const m0 = Array.isArray(d) ? d[0] : (d.modList?.[0] ?? d);
        if (m0?.modid) { out.loaders.add("forge"); out.primaryIds.push(lc(m0.modid)); }
      } catch { /* ignore */ }
    }
  }
  return out;
}

// 同じファイル（パス・サイズ・更新日時が同じ）は解析し直さない
const parsedCache = new Map<string, Parsed>();
function parseJarFile(file: string): Parsed {
  let key: string | null = null;
  try { const st = fs.statSync(file); key = `${file}|${st.size}|${st.mtimeMs}`; } catch { /* stat できなければ読み込みで失敗する */ }
  const hit = key ? parsedCache.get(key) : undefined;
  if (hit) return hit;
  const zip = openZip(file);
  try {
    const p = parseJar(zip, 0);
    if (key) { if (parsedCache.size > 4000) parsedCache.clear(); parsedCache.set(key, p); }
    return p;
  } finally {
    zip.close();
  }
}

// ── バージョン範囲の判定（判定できないときは null を返し、問題として報告しない） ──
const nums = (s: string): number[] | null => {
  const out: number[] = [];
  for (const p of s.split(".")) {
    if (!/^\d+$/.test(p)) return null;
    out.push(parseInt(p, 10));
  }
  return out.length ? out : null;
};
const cmp = (a: number[], b: number[], len = Math.max(a.length, b.length)): number => {
  for (let i = 0; i < len; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
};

function fabricSatisfies(range: string, ver: number[]): boolean | null {
  const norm = range.trim().replace(/(>=|<=|>|<|=|~|\^)\s+/g, "$1");
  if (norm === "" || norm === "*") return true;
  let anyUnknown = false;
  for (const alt of norm.split("||")) {
    let ok = true, known = true;
    for (const tok of alt.trim().split(/\s+/)) {
      const m = tok.match(/^(>=|<=|>|<|=|~|\^)?(.+)$/);
      if (!m) { known = false; break; }
      const op = m[1] ?? "";
      const vs = m[2].replace(/-+$/, "");
      if (vs === "*") continue;
      const segs = vs.split(".");
      const wi = segs.findIndex(s => /^[xX*]$/.test(s));
      let vn: number[] | null;
      let prefixOnly = false;
      if (wi >= 0) { vn = wi === 0 ? [] : nums(segs.slice(0, wi).join(".")); prefixOnly = true; }
      else vn = nums(vs.replace(/-.*$/, ""));
      if (!vn) { known = false; break; }
      let r: boolean;
      if (prefixOnly || ((op === "" || op === "=") && vn.length < 3)) r = cmp(ver, vn, vn.length) === 0;
      else if (op === "" || op === "=") r = cmp(ver, vn) === 0;
      else if (op === ">=") r = cmp(ver, vn, vn.length) >= 0;
      else if (op === ">") r = cmp(ver, vn, vn.length) > 0;
      else if (op === "<=") r = cmp(ver, vn, vn.length) <= 0;
      else if (op === "<") r = cmp(ver, vn, vn.length) < 0;
      else if (op === "~") r = cmp(ver, vn.slice(0, vn.length >= 2 ? 2 : 1)) >= 0 && cmp(ver, vn, vn.length >= 2 ? 2 : 1) === 0 && cmp(ver, vn) >= 0;
      else r = ver[0] === vn[0] && cmp(ver, vn) >= 0; // ^
      if (!r) ok = false;
    }
    if (!known) { anyUnknown = true; continue; }
    if (ok) return true;
  }
  return anyUnknown ? null : false;
}

function mavenSatisfies(range: string, ver: number[]): boolean | null {
  const re = /([\[(])\s*([^,\])]*?)\s*(?:(,)\s*([^,\])]*?)\s*)?([\])])/g;
  let found = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(range))) {
    found = true;
    const [, lo, a, comma, b, hi] = m;
    if (!comma) {
      const v = nums(a);
      if (!v) return null;
      if (cmp(ver, v) === 0) return true;
      continue;
    }
    let ok = true;
    if (a) { const v = nums(a); if (!v) return null; const c = cmp(ver, v); ok = lo === "[" ? c >= 0 : c > 0; }
    if (ok && b) { const v = nums(b); if (!v) return null; const c = cmp(ver, v); ok = hi === "]" ? c <= 0 : c < 0; }
    if (ok) return true;
  }
  return found ? false : null;
}

function mcSatisfied(range: string | string[] | null | undefined, mcVer: string): boolean | null {
  if (!range) return null;
  const ver = nums(mcVer);
  if (!ver) return null;
  const one = (r: string): boolean | null => (/[\[(]/.test(r) && /[\])]/.test(r) ? mavenSatisfies(r, ver) : fabricSatisfies(r, ver));
  if (Array.isArray(range)) {
    const rs = range.map(one);
    if (rs.some(r => r === true)) return true;
    return rs.every(r => r === false) ? false : null;
  }
  return one(range);
}

const LOADER_LABEL: Record<string, string> = { fabric: "Fabric", quilt: "Quilt", forge: "Forge", neoforge: "NeoForge" };

export async function runHealthCheck(dir: string, mcVer: string, loader: string): Promise<HealthReport> {
  const issues: HealthIssue[] = [];
  const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".jar")).sort();
  const parsed = new Map<string, Parsed>();

  for (const f of files) {
    try {
      parsed.set(f, parseJarFile(path.join(dir, f)));
    } catch {
      issues.push({ severity: "error", kind: "unreadable", file: f, message: "jarファイルとして開けません（ダウンロードが壊れている可能性があります）" });
    }
    await new Promise<void>(resolve => setImmediate(resolve)); // 画面が固まらないよう1件ごとに処理を譲る
  }

  // ① 重複
  const byId = new Map<string, string[]>();
  const provided = new Set<string>(BUILTIN_IDS);
  for (const [f, p] of parsed) {
    for (const id of new Set(p.primaryIds)) byId.set(id, [...(byId.get(id) ?? []), f]);
    for (const id of [...p.primaryIds, ...p.provided]) provided.add(id);
  }
  for (const [id, fs_] of byId) {
    if (fs_.length > 1) {
      issues.push({ severity: "error", kind: "duplicate", file: fs_.join(" / "), message: `Mod ID「${id}」が複数のファイルに含まれています。どれか1つを残してください` });
    }
  }
  const hasFabricApi = Array.from(provided).some(id => id.startsWith("fabric-api"));

  for (const [f, p] of parsed) {
    if (!p.loaders.size) {
      issues.push({ severity: "warn", kind: "unreadable", file: f, message: "Modの情報が読み取れません（ライブラリ等の可能性があります）" });
      continue;
    }
    // ② ローダー違い
    const matches = p.loaders.has(loader);
    if (!matches) {
      const used = Array.from(p.loaders).map(l => LOADER_LABEL[l] ?? l).join(" / ");
      issues.push({ severity: "warn", kind: "loader-mismatch", file: f, message: `${used} 用のModです（現在のローダー: ${LOADER_LABEL[loader] ?? loader}）` });
    }
    const use = matches ? loader : Array.from(p.loaders)[0];
    // ③ 前提Mod不足
    for (const r of p.req.get(use) ?? []) {
      if (provided.has(r.id)) continue;
      if (r.id === "fabric" && hasFabricApi) continue; // "fabric" は Fabric API の別名
      issues.push({ severity: "error", kind: "missing-dependency", file: f, message: `前提Mod「${r.id}」が見つかりません${r.range && r.range !== "*" ? `（要求: ${r.range}）` : ""}` });
    }
    // ④ Minecraft バージョン
    if (matches) {
      const range = p.mc.get(loader);
      if (mcSatisfied(range, mcVer) === false) {
        issues.push({ severity: "warn", kind: "mc-version", file: f, message: `Minecraft ${mcVer} に対応していない可能性があります（要求: ${Array.isArray(range) ? range.join(" または ") : range}）` });
      }
    }
  }

  const order = { error: 0, warn: 1 } as const;
  issues.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file));
  return { dir, scanned: files.length, issues };
}
