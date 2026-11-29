import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

// ══════════════════════════════════════════════════════════════
// 元に戻せる更新
//  更新で「削除」「置換」「追加」したファイルを記録し、あとから元の状態に戻せるようにする。
//  古いファイルは削除せず、アプリ専用の退避フォルダ（userData/undo/<日時>/files）へ移動する。
//  ※ Minecraft が読み込むフォルダ内には何も残さないため、退避ファイルがゲームに影響することはない。
// ══════════════════════════════════════════════════════════════
export type UndoRecord =
  | { type: "added"; path: string }                         // 新しく追加したファイル → 戻すときは削除
  | { type: "moved"; original: string; stored: string }     // 削除/置換のため退避した旧ファイル → 戻すときは元の場所へ
  | { type: "overwritten"; path: string; stored: string };  // 同名ファイルを上書きした → 戻すときは退避した内容で置き換え

interface Manifest { id: string; label: string; createdAt: string; records: UndoRecord[]; }

export interface UndoSessionInfo {
  id: string; label: string; createdAt: string;
  added: number; moved: number; overwritten: number;
}

const MAX_SESSIONS = 10;
const undoRoot = () => path.join(app.getPath("userData"), "undo");
const manifestPath = (dir: string) => path.join(dir, "manifest.json");

function moveFile(src: string, dest: string) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(src, dest);
  } catch (e: any) {
    if (e?.code !== "EXDEV") throw e; // 別ドライブ間はコピー→削除で移動する
    fs.copyFileSync(src, dest);
    fs.unlinkSync(src);
  }
}

export class UndoSession {
  readonly dir: string;
  private records: UndoRecord[] = [];
  private counter = 0;

  constructor(readonly id: string, readonly label: string, readonly createdAt: string) {
    this.dir = path.join(undoRoot(), id);
    fs.mkdirSync(path.join(this.dir, "files"), { recursive: true });
  }

  private storedPath(src: string): string {
    return path.join(this.dir, "files", `${String(++this.counter).padStart(4, "0")}_${path.basename(src)}`);
  }

  /** 1操作ごとに保存する（途中でアプリが終了しても、ここまでの分は元に戻せる） */
  private save() {
    const m: Manifest = { id: this.id, label: this.label, createdAt: this.createdAt, records: this.records };
    fs.writeFileSync(manifestPath(this.dir), JSON.stringify(m, null, 1), "utf-8");
  }

  /** 削除・置換される旧ファイルを退避フォルダへ移動する。成功したら true */
  trash(p: string): boolean {
    if (!fs.existsSync(p)) return false;
    const stored = this.storedPath(p);
    moveFile(p, stored);
    this.records.push({ type: "moved", original: p, stored });
    this.save();
    return true;
  }

  /** 同名ファイルを上書きする前に内容をコピーしておく。上書きしなかった場合は discardStash で破棄する */
  stash(p: string): string | null {
    if (!fs.existsSync(p)) return null;
    const stored = this.storedPath(p);
    fs.copyFileSync(p, stored);
    return stored;
  }
  commitStash(p: string, stored: string) {
    this.records.push({ type: "overwritten", path: p, stored });
    this.save();
  }
  discardStash(stored: string) {
    try { fs.rmSync(stored, { force: true }); } catch { /* ignore */ }
  }

  recordAdded(p: string) {
    this.records.push({ type: "added", path: p });
    this.save();
  }

  get changeCount(): number { return this.records.length; }

  /** 実行終了時に呼ぶ。何も変更がなければ記録を残さない。古い記録は上限を超えた分から削除する */
  finish() {
    if (!this.records.length) {
      try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch { /* ignore */ }
      return;
    }
    this.save();
    pruneSessions();
  }
}

export function createUndoSession(label: string): UndoSession {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const id = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2, 5)}`;
  return new UndoSession(id, label, d.toISOString());
}

function readManifest(id: string): Manifest | null {
  try {
    return JSON.parse(fs.readFileSync(manifestPath(path.join(undoRoot(), id)), "utf-8"));
  } catch {
    return null;
  }
}

export function listUndoSessions(): UndoSessionInfo[] {
  let ids: string[] = [];
  try { ids = fs.readdirSync(undoRoot()); } catch { return []; }
  const out: UndoSessionInfo[] = [];
  for (const id of ids) {
    const m = readManifest(id);
    if (!m) continue;
    const count = (t: string) => m.records.filter(r => r.type === t).length;
    out.push({ id: m.id, label: m.label, createdAt: m.createdAt, added: count("added"), moved: count("moved"), overwritten: count("overwritten") });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function pruneSessions() {
  for (const s of listUndoSessions().slice(MAX_SESSIONS)) {
    try { fs.rmSync(path.join(undoRoot(), s.id), { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export interface RevertResult { restored: number; removed: number; skipped: string[]; errors: string[]; }

export function revertUndoSession(id: string): RevertResult {
  if (!/^[\w-]+$/.test(id)) throw new Error("不正な記録IDです");
  const m = readManifest(id);
  if (!m) throw new Error("この更新の記録が見つかりません");
  const res: RevertResult = { restored: 0, removed: 0, skipped: [], errors: [] };

  // 新しい操作から順に戻す
  for (const r of [...m.records].reverse()) {
    try {
      if (r.type === "added") {
        if (fs.existsSync(r.path)) { fs.unlinkSync(r.path); res.removed++; }
      } else if (r.type === "moved") {
        if (fs.existsSync(r.original)) { res.skipped.push(`${path.basename(r.original)}（同名のファイルが既にあるため復元しませんでした）`); continue; }
        moveFile(r.stored, r.original);
        res.restored++;
      } else if (r.type === "overwritten") {
        moveFile(r.stored, r.path); // 上書き（renameは既存ファイルを置き換える）
        res.restored++;
      }
    } catch (e: any) {
      const name = "original" in r ? r.original : r.path;
      res.errors.push(`${path.basename(name)}: ${e?.message ?? e}`);
    }
  }
  // 完全に戻せたときだけ記録を片付ける（戻せなかったものの退避ファイルは残す）
  if (!res.errors.length && !res.skipped.length) {
    try { fs.rmSync(path.join(undoRoot(), id), { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return res;
}
