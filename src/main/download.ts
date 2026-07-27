import * as fs from "fs";

const USER_AGENT = "MC-Pack-Updater/6.0";

export async function downloadFile(url: string, dest: string, onProgress?: (p: number) => void): Promise<void> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  let done = 0;
  const fileStream = fs.createWriteStream(dest);
  const reader = (res.body as any).getReader ? (res.body as any).getReader() : null;

  if (reader) {
    // Web ReadableStream (undici/fetch)
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { done: finished, value } = await reader.read();
      if (finished) break;
      done += value.length;
      fileStream.write(Buffer.from(value));
      if (onProgress && total) onProgress(done / total);
    }
    fileStream.end();
  } else {
    // Node stream fallback
    await new Promise<void>((resolve, reject) => {
      const nodeStream = res.body as any;
      nodeStream.on("data", (chunk: Buffer) => {
        done += chunk.length;
        fileStream.write(chunk);
        if (onProgress && total) onProgress(done / total);
      });
      nodeStream.on("end", () => { fileStream.end(); resolve(); });
      nodeStream.on("error", reject);
    });
  }
  await new Promise<void>((resolve) => fileStream.on("finish", () => resolve()));
}
