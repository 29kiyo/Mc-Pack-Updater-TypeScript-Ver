import * as crypto from "crypto";
import * as fs from "fs";
import {
  MODRINTH_API, CURSEFORGE_API, MC_VERSIONS_FALLBACK,
  DL_BOTH, DL_CF_FIRST, DL_MR, DL_CF, CF_LOADER, CF_GAME, MR_MOD,
} from "../shared/constants";

const USER_AGENT = "MC-Pack-Updater/6.0";
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 3;

// ══════════════════════════════════════════════════════════════
// HTTP 共通処理
//  - タイムアウトなしの fetch は回線不調時に永久に待ち続けて「固まった」ように見えるため必ず期限を付ける
//  - 429(レート制限) / 5xx / 通信エラーは指数バックオフで再試行する
//  - 404 など「存在しない」ことを表す応答と、通信失敗を区別できるよう HttpError を投げる
//    (通信失敗を「見つからない」と誤認すると、古いファイルを誤って削除する原因になる)
// ══════════════════════════════════════════════════════════════
export class HttpError extends Error {
  constructor(public status: number, statusText: string) {
    super(`HTTP ${status} ${statusText}`.trim());
    this.name = "HttpError";
  }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

async function fetchWithRetry(url: string, init: FetchInit = {}): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new HttpError(res.status, res.statusText);
        if (attempt < MAX_RETRIES) {
          const retryAfter = Number(res.headers.get("retry-after"));
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : 500 * 2 ** attempt);
          continue;
        }
        throw lastErr;
      }
      return res;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      lastErr = e;
      if (attempt < MAX_RETRIES) { await sleep(500 * 2 ** attempt); continue; }
    }
  }
  if (lastErr instanceof Error && lastErr.name === "TimeoutError") throw new Error("通信がタイムアウトしました");
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function httpGetJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetchWithRetry(url, { headers: { "User-Agent": USER_AGENT, ...headers } });
  if (!res.ok) throw new HttpError(res.status, res.statusText);
  return res.json();
}

async function httpPostJson(url: string, body: unknown): Promise<any> {
  const res = await fetchWithRetry(url, {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new HttpError(res.status, res.statusText);
  return res.json();
}

const isNotFound = (e: unknown) => e instanceof HttpError && e.status === 404;

// 同じファイル（パス・サイズ・更新日時が同じ）のハッシュは再計算しない。
// ストリームで読むため、大きなファイルでもメモリを使わず、読み込み待ちの間も他の処理が進む。
const sha1Cache = new Map<string, string>();
export async function sha1File(file: string): Promise<string> {
  const st = await fs.promises.stat(file);
  const key = `${file}|${st.size}|${st.mtimeMs}`;
  const hit = sha1Cache.get(key);
  if (hit) return hit;
  const h = crypto.createHash("sha1");
  for await (const chunk of fs.createReadStream(file)) h.update(chunk as Buffer);
  const digest = h.digest("hex");
  if (sha1Cache.size > 4000) sha1Cache.clear();
  sha1Cache.set(key, digest);
  return digest;
}

export function cleanName(raw: string): string {
  // "3D+Ladders+v1.2" のように空白の代わりに + が使われている名前は空白に直す
  if (!/\s/.test(raw) && raw.includes("+")) raw = raw.replace(/\+/g, " ");
  // "0.7.0+1.20.x-1.21.x" のように + を含む末尾のバージョン表記
  raw = raw.replace(/[\s_\-.]+v?\d+(?:\.\d+)+\+[\w.+\-]*$/i, "");
  let n = raw.replace(/[\s_\-.]+(mc|for|fabric|forge|neoforge)\d+[.\d]*$/i, "");
  n = n.replace(/[\s_\-.]+v\d+[.\d]*[a-zA-Z]*$/i, "");
  n = n.replace(/[\s_\-.]+\d+\.\d+[.\d]*[a-zA-Z]*$/i, "");
  n = n.trim().replace(/^[ _\-.]+|[ _\-.]+$/g, "");
  return n || raw;
}

// ※ renderer 側は IPC 経由で値のコピーを受け取るため、配列の同一性では「フォールバックかどうか」を
//   判定できない。そのため offline フラグを明示的に返す。
export async function fetchMcVersions(): Promise<{ versions: string[]; offline: boolean }> {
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
    return releases.length ? { versions: releases, offline: false } : { versions: MC_VERSIONS_FALLBACK, offline: true };
  } catch {
    return { versions: MC_VERSIONS_FALLBACK, offline: true };
  }
}

// ── Modrinth ──────────────────────────────────────────────
export interface ProjectMatch {
  pid: string;
  title: string | null;
  /** ハッシュ・ID・タイトル完全一致で特定できた場合 true。名前検索の「それらしい候補」は false */
  exact: boolean;
  via: "hash" | "id" | "search";
}

const normTitle = (s: string) => s.toLowerCase().replace(/§./g, "").replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, "");

/** 名前の一致度が十分高いか（完全一致、または一方が他方をほぼ含む） */
function isGoodMatch(query: string, title: string): boolean {
  const a = normTitle(query), b = normTitle(title);
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return l.includes(s) && s.length / l.length >= 0.6;
}

/**
 * Modrinth のプロジェクトを特定する。
 * strict=true（手元のファイルを更新する場合）では、名前検索の結果が名前とほぼ一致しないときは null を返す。
 * 以前は検索結果の先頭を無条件に採用していたため、Modrinth にない自作パックなどが
 * まったく別のプロジェクトに置き換わる（旧ファイル削除ONだと元のファイルまで消える）恐れがあった。
 */
export async function mrFindProject(sha1: string | null, modId: string, name: string, mrType: string, strict = false): Promise<ProjectMatch | null> {
  let netErr: unknown = null;
  if (sha1) {
    try {
      const v = await httpGetJson(`${MODRINTH_API}/version_file/${sha1}?algorithm=sha1`);
      if (v.project_id) return { pid: v.project_id, title: null, exact: true, via: "hash" };
    } catch (e) { if (!isNotFound(e)) netErr = e; }
  }
  if (modId) {
    try {
      const p = await httpGetJson(`${MODRINTH_API}/project/${encodeURIComponent(modId)}`);
      if (p.id) return { pid: p.id, title: p.title ?? null, exact: true, via: "id" };
    } catch (e) { if (!isNotFound(e)) netErr = e; }
  }
  const params = new URLSearchParams({
    query: name, limit: "5",
    facets: JSON.stringify([[`project_type:${mrType}`]]),
  });
  const hits: any[] = (await httpGetJson(`${MODRINTH_API}/search?${params}`)).hits ?? [];
  if (!hits.length) {
    if (netErr) throw netErr;
    return null;
  }
  const exactHit = hits.find(h => normTitle(h.title ?? "") === normTitle(name) || String(h.slug ?? "").toLowerCase() === name.toLowerCase());
  if (exactHit) return { pid: exactHit.project_id, title: exactHit.title ?? null, exact: true, via: "search" };
  const goodHit = hits.find(h => isGoodMatch(name, h.title ?? ""));
  if (goodHit) return { pid: goodHit.project_id, title: goodHit.title ?? null, exact: false, via: "search" };
  if (strict) return null;
  return { pid: hits[0].project_id, title: hits[0].title ?? null, exact: false, via: "search" };
}

export async function mrGetVersions(pid: string, mcVer: string, loader: string, mrType = MR_MOD): Promise<any[]> {
  const p = new URLSearchParams({ game_versions: JSON.stringify([mcVer]) });
  if (mrType === MR_MOD) p.set("loaders", JSON.stringify([loader]));
  try {
    return await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${p}`);
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
}

// ══════════════════════════════════════════════════════════════
// バルクバージョン解決（POST /version_files/update）
// 既存ファイルのsha1ハッシュをまとめて送り、各ハッシュに対応する
// 「対応MCバージョン・Loaderでの最新バージョン」を1リクエストで一括取得する。
// Mod一括更新のように「ローカルにファイルが既にある」場合にのみ使える
// （名前検索のみのMod検索タブでは使えない＝そちらは従来どおり）。
const BULK_CHUNK_SIZE = 200;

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
  const res = await fetchWithRetry(url, {
    headers: { "User-Agent": USER_AGENT, "x-api-key": apiKey, "Accept": "application/json" },
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error(`HTTP ${res.status}（APIキーが正しいか確認してください）`);
    throw new HttpError(res.status, res.statusText);
  }
  return res.json();
}

export async function cfSearch(name: string, apiKey: string, classId: number, strict = false): Promise<{ id: number; websiteUrl: string | null } | null> {
  const params = new URLSearchParams({
    gameId: String(CF_GAME), classId: String(classId),
    searchFilter: name, pageSize: "5", sortField: "2", sortOrder: "desc",
  });
  const results = (await cfReq(`${CURSEFORGE_API}/mods/search?${params}`, apiKey)).data ?? [];
  if (!results.length) return null;
  const exact = results.find((r: any) => (r.name ?? "").toLowerCase() === name.toLowerCase());
  const hit = exact ?? results.find((r: any) => isGoodMatch(name, r.name ?? "")) ?? (strict ? null : results[0]);
  return hit ? { id: hit.id, websiteUrl: hit.links?.websiteUrl ?? null } : null;
}

export async function cfGetFile(cfId: number, mcVer: string, loader: string, apiKey: string, mrType = MR_MOD): Promise<any | null> {
  const loaderId = mrType === MR_MOD ? (CF_LOADER[loader] ?? 0) : 0;
  const params = new URLSearchParams({ gameVersion: mcVer, modLoaderType: String(loaderId), pageSize: "10" });
  const files = (await cfReq(`${CURSEFORGE_API}/mods/${cfId}/files?${params}`, apiKey)).data ?? [];
  files.sort((a: any, b: any) => {
    const ra = a.releaseType ?? 9, rb = b.releaseType ?? 9;
    if (ra !== rb) return ra - rb;
    return (b.id ?? 0) - (a.id ?? 0);
  });
  return files[0] ?? null;
}

export type LogCb = (msg: string, tag?: string) => void;

export interface FindDlInfoResult {
  dlUrl: string | null;
  dlFname: string | null;
  source: string | null;
  versionObj: any | null;
  /** 通信エラー等で「本当に存在しないのか」を判定できなかった場合 true（この場合ファイル削除系の処理は行わない） */
  hadError: boolean;
  /** 変更後のバージョン表記と対応ローダー（確認画面・結果表示用） */
  newVersion: string | null;
  newLoaders: string[];
  /** ブラウザで開けるプロジェクトページ */
  projectUrl: string | null;
  /** 外部ツールからDLできない場合に、手動DL用として案内するURL */
  manualUrl: string | null;
}

// ── リクエストキャッシュ（1回の実行内で同一プロジェクト/バージョンへの
//    問い合わせが重複した場合に、実際のAPIリクエストを再利用して減らす）
//    Promiseをキャッシュする single-flight 方式のため、並列実行中に
//    同じキーへ複数ワーカーが同時に到達しても実際のリクエストは1回で済む。
//    失敗した結果はキャッシュに残さない（一時的な通信エラーが以降ずっと再利用されるのを防ぐ）。
export interface RequestCache {
  projectLookup: Map<string, Promise<ProjectMatch | null>>;
  versionLookup: Map<string, Promise<any[]>>;
  slugLookup: Map<string, Promise<string>>;
}
export function createRequestCache(): RequestCache {
  return { projectLookup: new Map(), versionLookup: new Map(), slugLookup: new Map() };
}

function memo<T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let p = map.get(key);
  if (!p) {
    p = make();
    map.set(key, p);
    p.catch(() => { if (map.get(key) === p) map.delete(key); });
  }
  return p;
}

function cachedFindProject(cache: RequestCache | undefined, sha1: string | null, modId: string, name: string, mrType: string, strict: boolean): Promise<ProjectMatch | null> {
  if (!cache) return mrFindProject(sha1, modId, name, mrType, strict);
  return memo(cache.projectLookup, `${sha1 ?? ""}|${modId}|${name.toLowerCase()}|${mrType}|${strict}`, () => mrFindProject(sha1, modId, name, mrType, strict));
}

export function cachedGetVersions(cache: RequestCache | undefined, pid: string, mcVer: string, loader: string, mrType: string): Promise<any[]> {
  if (!cache) return mrGetVersions(pid, mcVer, loader, mrType);
  return memo(cache.versionLookup, `${pid}|${mcVer}|${loader}|${mrType}`, () => mrGetVersions(pid, mcVer, loader, mrType));
}

/** Modrinth プロジェクトの slug（= 多くの場合 mod_id と一致）を返す。依存Modが導入済みかの判定に使う */
export function cachedGetSlug(cache: RequestCache, pid: string): Promise<string> {
  return memo(cache.slugLookup, pid, async () => String((await httpGetJson(`${MODRINTH_API}/project/${pid}`)).slug ?? ""));
}

export async function findDlInfo(
  name: string, modId: string, path: string | undefined,
  mcVer: string, loader: string, mode: string, cfKey: string,
  mrType: string, cfClass: number, logCb: LogCb, verOverride?: string | null,
  cache?: RequestCache,
): Promise<FindDlInfoResult> {
  const doMr = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_MR;
  const doCf = mode === DL_BOTH || mode === DL_CF_FIRST || mode === DL_CF;
  const result: FindDlInfoResult = {
    dlUrl: null, dlFname: null, source: null, versionObj: null, hadError: false,
    newVersion: null, newLoaders: [], projectUrl: null, manualUrl: null,
  };

  const tryMr = async () => {
    try {
      const sha1 = path && fs.existsSync(path) ? await sha1File(path) : null;
      // 手元のファイルがある場合は、名前だけの曖昧な一致で別のプロジェクトに置き換えないよう厳密に判定する
      const match = await cachedFindProject(cache, sha1, modId, name, mrType, !!path);
      if (!match) { logCb(path ? "  Modrinth: 一致するプロジェクトが見つかりません（名前が近い候補もなし）" : "  Modrinth: 見つからず", "warn"); return; }
      if (match.via === "search") logCb(`  Modrinth: 「${match.title ?? match.pid}」${match.exact ? "と一致" : "を候補として使用（名前が完全一致ではありません）"}`, match.exact ? "info" : "warn");
      const pid = match.pid;
      result.projectUrl = `https://modrinth.com/project/${pid}`;
      let vs: any[];
      if (verOverride) {
        vs = [await httpGetJson(`${MODRINTH_API}/version/${verOverride}`)];
        logCb("  Modrinth: 指定バージョンを使用", "info");
      } else {
        vs = await cachedGetVersions(cache, pid, mcVer, loader, mrType);
      }
      if (!vs.length) { logCb(`  Modrinth: ${mcVer} 対応なし`, "warn"); return; }
      const [du, df] = mrBestFile(vs[0]);
      if (!du || !df) { logCb("  Modrinth: ダウンロード可能なファイルがありません", "warn"); return; }
      result.versionObj = vs[0];
      result.newVersion = vs[0].version_number ?? null;
      result.newLoaders = Array.isArray(vs[0].loaders) ? vs[0].loaders : [];
      result.dlUrl = du; result.dlFname = df; result.source = "Modrinth";
      logCb(`  ✓ Modrinth: ${df}`, "ok");
    } catch (e: any) {
      result.hadError = true;
      logCb(`  Modrinth エラー: ${e.message ?? e}`, "err");
    }
  };

  const tryCf = async () => {
    try {
      const cf = await cfSearch(name, cfKey, cfClass, !!path);
      if (!cf) { logCb("  CurseForge: 見つからず", "warn"); return; }
      const cfId = cf.id;
      result.projectUrl = result.projectUrl ?? cf.websiteUrl;
      const fi = await cfGetFile(cfId, mcVer, loader, cfKey, mrType);
      if (!fi) { logCb(`  CurseForge: ${mcVer} 対応なし`, "warn"); return; }
      if (!fi.downloadUrl) {
        // 作者がサードパーティ配布を禁止している場合、APIはURLを返さない
        logCb(`  CurseForge: ${fi.fileName} は外部ツールからのDLが許可されていません（CurseForgeのサイトから手動でDLしてください）`, "warn");
        result.manualUrl = cf.websiteUrl;
        return;
      }
      result.newVersion = fi.displayName ?? fi.fileName ?? null;
      result.newLoaders = (Array.isArray(fi.gameVersions) ? fi.gameVersions : [])
        .filter((g: unknown) => typeof g === "string" && /^(fabric|forge|neoforge|quilt)$/i.test(g))
        .map((g: string) => g.toLowerCase());
      result.dlUrl = fi.downloadUrl; result.dlFname = fi.fileName; result.source = "CurseForge";
      logCb(`  ✓ CurseForge: ${fi.fileName}`, "ok");
    } catch (e: any) {
      result.hadError = true;
      logCb(`  CurseForge エラー: ${e.message ?? e}`, "err");
    }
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
  const params = new URLSearchParams({ query: name, limit: "5", facets: JSON.stringify([["project_type:plugin"]]) });
  const hits = (await httpGetJson(`${MODRINTH_API}/search?${params}`)).hits ?? [];
  if (!hits.length) return null;
  const exact = hits.find((h: any) => (h.title ?? "").toLowerCase() === name.toLowerCase());
  return (exact ?? hits[0]).project_id;
}

export async function mrGetPluginVersions(pid: string, loaders?: string[]): Promise<any[]> {
  const params = new URLSearchParams({ loaders: JSON.stringify(loaders ?? []) });
  try {
    return await httpGetJson(`${MODRINTH_API}/project/${pid}/version?${params}`);
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
}

export interface PluginFindResult {
  dlUrl: string | null; dlFname: string | null; pid: string | null; hadError: boolean;
  newVersion: string | null; newLoaders: string[]; projectUrl: string | null;
}

export async function findPlugin(name: string, logCb: LogCb, verId?: string | null, loaders?: string[]): Promise<PluginFindResult> {
  const empty: PluginFindResult = { dlUrl: null, dlFname: null, pid: null, hadError: false, newVersion: null, newLoaders: [], projectUrl: null };
  try {
    const pid = await mrSearchPlugin(name);
    if (!pid) { logCb("  Modrinth: 見つからず", "warn"); return empty; }
    const projectUrl = `https://modrinth.com/project/${pid}`;
    let vs: any[];
    if (verId) vs = [await httpGetJson(`${MODRINTH_API}/version/${verId}`)];
    else vs = await mrGetPluginVersions(pid, loaders);
    if (!vs.length) { logCb("  Modrinth: 対応バージョンなし", "warn"); return { ...empty, pid, projectUrl }; }
    const [du, df] = mrBestFile(vs[0]);
    if (!du || !df) { logCb("  Modrinth: ダウンロード可能なファイルがありません", "warn"); return { ...empty, pid, projectUrl }; }
    logCb(`  ✓ Modrinth: ${df}`, "ok");
    return {
      dlUrl: du, dlFname: df, pid, hadError: false, projectUrl,
      newVersion: vs[0].version_number ?? null,
      newLoaders: Array.isArray(vs[0].loaders) ? vs[0].loaders : [],
    };
  } catch (e: any) {
    logCb(`  Modrinth エラー: ${e.message ?? e}`, "err");
    return { ...empty, hadError: true };
  }
}
