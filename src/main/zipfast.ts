import * as fs from "fs";
import * as zlib from "zlib";

// ══════════════════════════════════════════════════════════════
// 軽量な ZIP リーダー（jar 解析用）
//  adm-zip は「ファイル全体を読み込み、全エントリを展開用に解析」するため、
//  数十MBの jar を何十個も開くと時間もメモリも大きくかかっていた。
//  ここでは末尾の「セントラルディレクトリ」だけを読み、必要なエントリ（fabric.mod.json など）だけを
//  ファイルの該当部分から直接読んで展開する。
//  ZIP64 や特殊な圧縮方式など、対応できないものは adm-zip に自動で切り替える（機能は減らさない）。
// ══════════════════════════════════════════════════════════════

export interface ZipLike {
  has(name: string): boolean;
  /** エントリの中身。無ければ null */
  read(name: string): Buffer | null;
  names(): string[];
  close(): void;
}

class Unsupported extends Error {}

interface CdEntry { method: number; compSize: number; size: number; offset: number; }

class FastZip implements ZipLike {
  private entries = new Map<string, CdEntry>();

  private constructor(private readAt: (pos: number, len: number) => Buffer, private total: number, private onClose: () => void) {}

  static fromFile(path: string): FastZip {
    const fd = fs.openSync(path, "r");
    try {
      const size = fs.fstatSync(fd).size;
      const z = new FastZip((pos, len) => {
        const b = Buffer.allocUnsafe(len);
        let got = 0;
        while (got < len) {
          const n = fs.readSync(fd, b, got, len - got, pos + got);
          if (n <= 0) throw new Error("zip: unexpected end of file");
          got += n;
        }
        return b;
      }, size, () => { try { fs.closeSync(fd); } catch { /* ignore */ } });
      z.parse();
      return z;
    } catch (e) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
      throw e;
    }
  }

  static fromBuffer(buf: Buffer): FastZip {
    const z = new FastZip((pos, len) => buf.subarray(pos, pos + len), buf.length, () => undefined);
    z.parse();
    return z;
  }

  private parse() {
    // 末尾から「セントラルディレクトリ終端」を探す（コメントがあっても最大 64KB 以内）
    const tailLen = Math.min(this.total, 22 + 0xffff);
    const tail = this.readAt(this.total - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Unsupported("zip: end of central directory not found");
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Unsupported("zip64");
    if (cdOffset + cdSize > this.total) throw new Unsupported("zip: bad central directory");

    const cd = this.readAt(cdOffset, cdSize);
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Unsupported("zip: bad central directory entry");
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);
      const compSize = cd.readUInt32LE(p + 20);
      const size = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const offset = cd.readUInt32LE(p + 42);
      if (compSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new Unsupported("zip64 entry");
      const name = cd.toString((flags & 0x800) ? "utf8" : "latin1", p + 46, p + 46 + nameLen);
      this.entries.set(name, { method, compSize, size, offset });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name: string): boolean { return this.entries.has(name); }
  names(): string[] { return Array.from(this.entries.keys()); }

  read(name: string): Buffer | null {
    const e = this.entries.get(name);
    if (!e) return null;
    const lh = this.readAt(e.offset, 30);
    if (lh.readUInt32LE(0) !== 0x04034b50) throw new Unsupported("zip: bad local header");
    const start = e.offset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
    const raw = this.readAt(start, e.compSize);
    let out: Buffer;
    if (e.method === 0) out = raw;
    else if (e.method === 8) out = zlib.inflateRawSync(raw);
    else throw new Unsupported(`zip: unsupported compression method ${e.method}`);
    if (out.length !== e.size) throw new Unsupported("zip: entry size mismatch");
    return out;
  }

  close() { this.onClose(); }
}

// ── adm-zip への切り替え（ZIP64 など、軽量リーダーで読めないときだけ使う） ──
function viaAdmZip(src: string | Buffer): ZipLike {
  // 使うときだけ読み込む（通常は一度も読み込まれないため、起動が軽くなる）
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AdmZip = require("adm-zip") as typeof import("adm-zip");
  const z = new AdmZip(src as any);
  return {
    has: (n) => !!z.getEntry(n),
    read: (n) => z.getEntry(n)?.getData() ?? null,
    names: () => z.getEntries().map(e => e.entryName),
    close: () => undefined,
  };
}

/** 軽量リーダーが途中で対応できないと分かったエントリは、その場で adm-zip に切り替えて読む */
function withFallback(fast: FastZip, src: string | Buffer): ZipLike {
  let slow: ZipLike | null = null;
  return {
    has: (n) => fast.has(n),
    names: () => fast.names(),
    read: (n) => {
      try {
        return fast.read(n);
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        slow ??= viaAdmZip(src);
        return slow.read(n);
      }
    },
    close: () => { fast.close(); slow?.close(); },
  };
}

export function openZip(path: string): ZipLike {
  try {
    return withFallback(FastZip.fromFile(path), path);
  } catch (e) {
    if (e instanceof Unsupported) return viaAdmZip(path);
    throw e;
  }
}

export function openZipBuffer(buf: Buffer): ZipLike {
  try {
    return withFallback(FastZip.fromBuffer(buf), buf);
  } catch (e) {
    if (e instanceof Unsupported) return viaAdmZip(buf);
    throw e;
  }
}
