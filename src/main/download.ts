import * as fs from "fs";
import * as path from "path";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";

const USER_AGENT = "MC-Pack-Updater/6.0";
const IDLE_TIMEOUT_MS = 30_000; // この時間データが一切流れてこなければ失敗扱いにする

export const CANCELLED_MESSAGE = "中止されました";

/**
 * ファイルをダウンロードする。
 *  - 「<dest>.part」に書き込み、完了してから dest へ置き換える
 *    (途中で失敗しても既存ファイルや壊れたjarを残さない)
 *  - ストリームのエラーを pipeline で一括処理する
 *    (従来は WriteStream の error が未処理で、メインプロセスのクラッシュ/永久待機の原因だった)
 *  - 無通信タイムアウト・キャンセル(AbortSignal)に対応
 *  - 進捗通知は 100ms に1回まで間引く（大量のIPCでUIが重くなるのを防ぐ）
 */
export async function downloadFile(
  url: string, dest: string, onProgress?: (p: number) => void, signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new Error(CANCELLED_MESSAGE);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // 同じ保存先へ同時に書き込む処理があっても衝突しないよう、一時ファイル名は呼び出しごとに一意にする
  const tmp = `${dest}.${Math.random().toString(36).slice(2, 8)}.part`;

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let idleTimer: NodeJS.Timeout | undefined;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => ctrl.abort(new Error("通信が途切れました（タイムアウト）")), IDLE_TIMEOUT_MS);
  };

  try {
    armIdle();
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());

    const total = Number(res.headers.get("content-length") ?? 0);
    const compressed = !!res.headers.get("content-encoding");
    let received = 0;
    let lastReport = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        received += chunk.length;
        armIdle();
        const now = Date.now();
        if (onProgress && total && now - lastReport >= 100) { lastReport = now; onProgress(Math.min(1, received / total)); }
        cb(null, chunk);
      },
    });

    await pipeline(Readable.fromWeb(res.body as any), meter, fs.createWriteStream(tmp), { signal: ctrl.signal });

    if (total && !compressed && received !== total) {
      throw new Error(`ダウンロードが不完全です (${received}/${total} bytes)`);
    }
    if (received === 0) throw new Error("空のファイルが返されました");
    onProgress?.(1);

    try {
      fs.renameSync(tmp, dest);
    } catch (e: any) {
      if (e?.code === "EPERM" || e?.code === "EBUSY") {
        throw new Error(`${path.basename(dest)} を書き込めません（Minecraftなどが使用中の可能性があります）`);
      }
      throw e;
    }
  } catch (e: any) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    if (signal?.aborted) throw new Error(CANCELLED_MESSAGE);
    if (e?.name === "AbortError" && ctrl.signal.reason instanceof Error) throw ctrl.signal.reason;
    throw e;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    signal?.removeEventListener("abort", onAbort);
  }
}
