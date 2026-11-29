// main プロセスとやり取りするデータの型（main/workers.ts・main/health.ts・main/undo.ts と同じ形）

export interface ResultEntry {
  key: string;
  id: string;
  name: string;
  status: "ok" | "fail" | "latest";
  detail: string;
  from?: string;
  to?: string;
  url?: string;
}

export interface HealthIssue {
  severity: "error" | "warn";
  kind: "duplicate" | "missing-dependency" | "loader-mismatch" | "mc-version" | "unreadable";
  file: string;
  message: string;
}
export interface HealthReport { dir: string; scanned: number; issues: HealthIssue[]; }

export interface UndoSessionInfo {
  id: string; label: string; createdAt: string;
  added: number; moved: number; overwritten: number;
}
export interface RevertResult { restored: number; removed: number; skipped: string[]; errors: string[]; }

/** 実行結果（main の run:* が返す値の共通部分） */
export interface RunResult {
  entries: ResultEntry[];
  cancelled: boolean;
  undoSessionId: string | null;
  modDir?: string | null;
  /** バックアップモードで保存した場所（元のファイルは変更していない） */
  backupOutDir?: string | null;
}
