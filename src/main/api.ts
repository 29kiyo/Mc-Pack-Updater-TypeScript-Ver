import * as crypto from "crypto";
import * as fs from "fs";
import {
  MODRINTH_API, CURSEFORGE_API, MC_VERSIONS_FALLBACK,
  DL_BOTH, DL_CF_FIRST, DL_MR, DL_CF, CF_LOADER, CF_GAME, MR_MOD,
} from "../shared/constants";

const USER_AGENT = "MC-Pack-Updater/6.0";

export async function httpGetJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return res.json();
}

export function sha1File(path: string): string {
  const h = crypto.createHash("sha1");
  h.update(fs.readFileSync(path));
  return h.digest("hex");
}

export function cleanName(raw: string): string {
  let n = raw.replace(/[\s_\-.]+(mc|for|fabric|forge|neoforge)\d+[.\d]*$/i, "");
  n = n.replace(/[\s_\-.]+v\d+[.\d]*[a-zA-Z]*$/i, "");
  n = n.replace(/[\s_\-.]+\d+\.\d+[.\d]*[a-zA-Z]*$/i, "");
  n = n.trim().replace(/^[ _\-.]+|[ _\-.]+$/g, "");
  return n || raw;
}

export async function fetchMcVersions(): Promise<string[]> {
  try {
    const data = await httpGetJson(`${MODRINTH_API}/tag/game_version`);
    const releases: string[] = data
      .filter((v: any) => v.version_type === "release" && String(v.version || "").includes("."))
      .map((v: any) => v.version as string);
    releases.sort((a, b) => {
      const ta = a.split(/[.\-]/).map(x => (/^\d+$/.test(x) ? parseInt(x, 10) : 0));
      const tb = b.split(/[.\-]/).map(x => (/^\d+$/.test(x) ? parseInt(x, 10) : 0));
      for (let i = 0; i < Math.max(ta.length, tb.length); i++) {
        const da = ta[i] ?? 0, db = tb[i] ?? 0;
        if (da !== db) return db - da; // descending
      }
      return 0;
    });
    return releases.length ? releases : MC_VERSIONS_FALLBACK;
  } catch {
    return MC_VERSIONS_FALLBACK;
  }
}

// ── Modrinth ──────────────────────────────────────────────
export async function mrFindProject(sha1: string | null, modId: string, name: string, mrType: string): Promise<string | null> {
  const attempts: Array<() => Promise<string | null>> = [
    async () => sha1 ? (await httpGetJson(`${MODRINTH_API}/version_file/${sha1}?algorithm=sha1`)).project_id ?? null : null,
    async () => modId ? (await httpGetJson(`${MODRINTH_API}/project/${modId}`)).id ?? null : null,
  ];
  for (const fn of attempts) {
    try {
      const r = await fn();
      if (r) return r;
    } catch { /* try next */ }
  }
  try {
    const params = new URLSearchParams({
      query: name, limit: "5",
      facets: JSON.stringify([[`project_type:${mrType}`]]),
    });
    const hits = (await httpGetJson(`${MODRINTH_API}/search?${params}`)).hits ?? [];
    if (!hits.length) return null;
    const exact = hits.find((h: any) => (h.title ?? "").toLowerCase() === name.toLowerCase());
    return (exact ?? hits[0]).project_id;
  } catch {
    return null;
  }
}

export async function mrGetVersions(pid: string, mcVer: string, loader: string, mrType = MR_MOD): Promise<any[]> {
  try {
    const p = new URLSearchParams({ game_versions: JSON.stringify([mcVer]) });
    if (mrType === MR_MOD) p.set("loaders", JSON.stringify([loader]));
    return await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${p}`);
  } catch {
    return [];
  }
}

async function httpPostJson(url: string, body: unknown): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return res.json();
}

// ══════════════════════════════════════════════════════════════
// バルクバージョン解決（POST /version_files/update）
// 既存ファイルのsha1ハッシュをまとめて送り、各ハッシュに対応する
// 「対応MCバージョン・Loaderでの最新バージョン」を1リクエストで一括取得する。
// Mod一括更新のように「ローカルにファイルが既にある」場合にのみ使える
// （名前検索のみのMod検索タブでは使えない＝そちらは従来どおり）。
// 1回のAPI呼び出しでN個のModを解決できるため、N×2回だった問い合わせを
// 実質1回（+見つからなかった分のフォールバック）まで減らせる。
const BULK_CHUNK_SIZE = 200; // Modrinth側の上限は非公開のため安全マージンを取って分割

export async function mrBulkLatestVersionsByHash(
  hashes: string[], loader: string, mcVer: string,
): Promise<Map<string, any>> {
  const result = new Map<string, any>();
  if (!hashes.length) return result;
  for (let i = 0; i < hashes.length; i += BULK_CHUNK_SIZE) {
    const chunk = hashes.slice(i, i + BULK_CHUNK_SIZE);
    try {
      const data = await httpPostJson(`${MODRINTH_API}/version_files/update`, {
        hashes: chunk,
        algorithm: "sha1",
        loaders: [loader],
        game_versions: [mcVer],
      });
      for (const [hash, versionObj] of Object.entries(data ?? {})) {
        result.set(hash, versionObj);
      }
    } catch {
      // このチャンクが失敗しても、該当ハッシュは呼び出し元で
      // 通常の個別検索にフォールバックされるため無視して続行する
    }
  }
  return result;
}

export function mrGetDeps(versionObj: any): Array<[string, string | null]> {
  return (versionObj.dependencies ?? [])
    .filter((d: any) => d.dependency_type === "required" && d.project_id)
    .map((d: any) => [d.project_id, d.version_id ?? null] as [string, string | null]);
}

export function mrBestFile(versionObj: any): [string | null, string | null] {
  let du: string | null = null, df: string | null = null;
  for (const fi of versionObj.files ?? []) {
    if (fi.primary || !du) {
      du = fi.url; df = fi.filename;
      if (fi.primary) break;
    }
  }
  return [du, df];
}

// ── CurseForge ────────────────────────────────────────────
async function cfReq(url: string, apiKey: string): Promise<any> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "x-api-key": apiKey, "Accept": "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return res.json();
}

export async function cfSearch(name: string, apiKey: string, classId: number): Promise<number | null> {
  const params = new URLSearchParams({
    gameId: String(CF_GAME), classId: String(classId),
    searchFilter: name, pageSize: "5", sortField: "2", sortOrder: "desc",
  });
  try {
    const results = (await cfReq(`${CURSEFORGE_API}/mods/search?${params}`, apiKey)).data ?? [];
    if (!results.length) return null;
    const exact = results.find((r: any) => (r.name ?? "").toLowerCase() === name.toLowerCase());
    return (exact ?? results[0]).id;
  } catch {
    return null;
  }
}

export async function cfGetFile(cfId: number, mcVer: string, loader: string, apiKey: string, mrType = MR_MOD): Promise<any | null> {
  const loaderId = mrType === MR_MOD ? (CF_LOADER[loader] ?? 0) : 0;
  const params = new URLSearchParams({ gameVersion: mcVer, modLoaderType: String(loaderId), pageSize: "10" });
  try {
    const files = (await cfReq(`${CURSEFORGE_API}/mods/${cfId}/files?${params}`, apiKey)).data ?? [];
    files.sort((a: any, b: any) => {
      const ra = a.releaseType ?? 9, rb = b.releaseType ?? 9;
      if (ra !== rb) return ra - rb;
      return (b.id ?? 0) - (a.id ?? 0);
    });
    return files[0] ?? null;
  } catch {
    return null;
  }
}

export type LogCb = (msg: string, tag?: string) => void;

export interface FindDlInfoResult {
  dlUrl: string | null;
  dlFname: string | null;
  source: string | null;
  versionObj: any | null;
}

// ── リクエストキャッシュ（1回の実行内で同一プロジェクト/バージョンへの
//    問い合わせが重複した場合に、実際のAPIリクエストを再利用して減らす）
//    Promiseをキャッシュする single-flight 方式のため、並列実行中に
//    同じキーへ複数ワーカーが同時に到達しても実際のリクエストは1回で済む。
export interface RequestCache {
  projectLookup: Map<string, Promise<string | null>>;
  versionLookup: Map<string, Promise<any[]>>;
}
export function createRequestCache(): RequestCache {
  return { projectLookup: new Map(), versionLookup: new Map() };
}

function cachedFindProject(cache: RequestCache | undefined, sha1: string | null, modId: string, name: string, mrType: string): Promise<string | null> {
  if (!cache) return mrFindProject(sha1, modId, name, mrType);
  const key = `${sha1 ?? ""}|${modId}|${name.toLowerCase()}|${mrType}`;
  let p = cache.projectLookup.get(key);
  if (!p) { p = mrFindProject(sha1, modId, name, mrType); cache.projectLookup.set(key, p); }
  return p;
}

export function cachedGetVersions(cache: RequestCache | undefined, pid: string, mcVer: string, loader: string, mrType: string): Promise<any[]> {
  if (!cache) return mrGetVersions(pid, mcVer, loader, mrType);
  const key = `${pid}|${mcVer}|${loader}|${mrType}`;
  let p = cache.versionLookup.get(key);
  if (!p) { p = mrGetVersions(pid, mcVer, loader, mrType); cache.versionLookup.set(key, p); }
  return p;
}

export async function findDlInfo(
  name: string, modId: string, path: string | undefined,
  mcVer: string, loader: string, mode: string, cfKey: string,
  mrType: string, cfClass: number, logCb: LogCb, verOverride?: string | null,
  cache?: RequestCache,
): Promise<FindDlInfoResult> {
  const doMr = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_MR;
  const doCf = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF;
  const result: FindDlInfoResult = { dlUrl: null, dlFname: null, source: null, versionObj: null };

  const tryMr = async () => {
    try {
      const sha1 = path && fs.existsSync(path) ? sha1File(path) : null;
      const pid = await cachedFindProject(cache, sha1, modId, name, mrType);
      if (!pid) { logCb("  Modrinth: 見つからず", "warn"); return; }
      let vs: any[];
      if (verOverride) {
        vs = [await httpGetJson(`${MODRINTH_API}/version/${verOverride}`)];
        logCb("  Modrinth: 指定バージョンを使用", "info");
      } else {
        vs = await cachedGetVersions(cache, pid, mcVer, loader, mrType);
      }
      if (!vs.length) { logCb(`  Modrinth: ${mcVer} 対応なし`, "warn"); return; }
      result.versionObj = vs[0];
      const [du, df] = mrBestFile(vs[0]);
      result.dlUrl = du; result.dlFname = df; result.source = "Modrinth";
      logCb(`  ✓ Modrinth: ${df}`, "ok");
    } catch (e: any) { logCb(`  Modrinth エラー: ${e.message ?? e}`, "err"); }
  };

  const tryCf = async () => {
    try {
      const cfId = await cfSearch(name, cfKey, cfClass);
      if (!cfId) { logCb("  CurseForge: 見つからず", "warn"); return; }
      const fi = await cfGetFile(cfId, mcVer, loader, cfKey, mrType);
      if (!fi) { logCb(`  CurseForge: ${mcVer} 対応なし`, "warn"); return; }
      result.dlUrl = fi.downloadUrl; result.dlFname = fi.fileName; result.source = "CurseForge";
      logCb(`  ✓ CurseForge: ${fi.fileName}`, "ok");
    } catch (e: any) { logCb(`  CurseForge エラー: ${e.message ?? e}`, "err"); }
  };

  if (mode === DL_CF_FIRST) {
    if (doCf) await tryCf();
    if (doMr && !result.dlUrl) await tryMr();
  } else {
    if (doMr) await tryMr();
    if (doCf && !result.dlUrl) await tryCf();
  }
  return result;
}

// ── Plugin (Modrinth) ────────────────────────────────────────
export async function mrSearchPlugin(name: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({ query: name, limit: "5", facets: JSON.stringify([["project_type:plugin"]]) });
    const hits = (await httpGetJson(`${MODRINTH_API}/search?${params}`)).hits ?? [];
    if (!hits.length) return null;
    const exact = hits.find((h: any) => (h.title ?? "").toLowerCase() === name.toLowerCase());
    return (exact ?? hits[0]).project_id;
  } catch {
    return null;
  }
}

export async function mrGetPluginVersions(pid: string, loaders?: string[]): Promise<any[]> {
  try {
    const params = new URLSearchParams({ loaders: JSON.stringify(loaders ?? []) });
    return await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${params}`);
  } catch {
    return [];
  }
}

export async function findPlugin(name: string, logCb: LogCb, verId?: string | null, loaders?: string[]):
  Promise<{ dlUrl: string | null; dlFname: string | null; pid: string | null }> {
  try {
    const pid = await mrSearchPlugin(name);
    if (!pid) { logCb("  Modrinth: 見つからず", "warn"); return { dlUrl: null, dlFname: null, pid: null }; }
    let vs: any[];
    if (verId) vs = [await httpGetJson(`${MODRINTH_API}/version/${verId}`)];
    else vs = await mrGetPluginVersions(pid, loaders);
    if (!vs.length) { logCb("  Modrinth: 対応バージョンなし", "warn"); return { dlUrl: null, dlFname: null, pid }; }
    const [du, df] = mrBestFile(vs[0]);
    logCb(`  ✓ Modrinth: ${df}`, "ok");
    return { dlUrl: du, dlFname: df, pid };
  } catch (e: any) {
    logCb(`  Modrinth エラー: ${e.message ?? e}`, "err");
    return { dlUrl: null, dlFname: null, pid: null };
  }
}
