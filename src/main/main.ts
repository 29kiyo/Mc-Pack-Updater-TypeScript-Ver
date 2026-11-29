import { app, BrowserWindow, screen, shell } from "electron";
import * as path from "path";
import { registerIpcHandlers } from "./ipc";
import { loadConfig, saveConfig } from "./config";

// このアプリはフォーム/テーブル主体でGPU描画を必要としないため、
// GPUプロセス起動を省略して起動を軽くする
app.disableHardwareAcceleration();

let mainWindow: BrowserWindow | null = null;

function resourcePath(...segs: string[]): string {
  const base = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "..");
  return path.join(base, "assets", ...segs);
}

/** 保存済みのウィンドウ位置が、現在接続されているどのディスプレイにも収まらない場合（モニタ取り外し等）は位置を捨てる */
function restoreBounds(): { width: number; height: number; x?: number; y?: number } {
  const def = { width: 1150, height: 780 };
  const b = loadConfig().window_bounds;
  if (!b || !Number.isFinite(b.width) || !Number.isFinite(b.height)) return def;
  const size = { width: Math.max(900, b.width), height: Math.max(600, b.height) };
  if (b.x === undefined || b.y === undefined) return size;
  const visible = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x! + 80 > a.x && b.x! < a.x + a.width - 80 && b.y! + 40 > a.y && b.y! < a.y + a.height - 40;
  });
  return visible ? { ...size, x: b.x, y: b.y } : size;
}

function createWindow() {
  const cfg = loadConfig();
  const bounds = restoreBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 960,
    minHeight: 620,
    title: "MC Pack Updater",
    icon: resourcePath("icon.ico"),
    autoHideMenuBar: true,
    backgroundColor: cfg.theme === "dark" ? "#1f1f1f" : "#f3f3f3",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // 使わない機能は初期化しない（スペルチェック辞書・WebGL・WebSQL は読み込み自体が起動とメモリの負担になる）
      spellcheck: false,
      webgl: false,
      enableWebSQL: false,
    },
  });
  const win = mainWindow;
  if (cfg.window_maximized === true) win.maximize();
  win.once("ready-to-show", () => win.show());
  win.setMenuBarVisibility(false);

  // 外部ページへの遷移・新規ウィンドウは許可しない（リンクは既定のブラウザで開く）
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
  registerIpcHandlers(() => mainWindow, resourcePath);

  win.on("close", () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const maximized = win.isMaximized();
    // 最大化中は「通常時のサイズ」を保存する
    saveConfig({ window_bounds: win.getNormalBounds(), window_maximized: maximized });
  });
  win.on("closed", () => { mainWindow = null; });
}

// 多重起動すると同じ設定ファイルを同時に書き換えてしまうため、2つ目の起動は既存ウィンドウを前面に出す
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
