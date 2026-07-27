import { app, BrowserWindow } from "electron";
import * as path from "path";
import { registerIpcHandlers } from "./ipc";

// このアプリはフォーム/テーブル主体でGPU描画を必要としないため、
// GPUプロセス起動を省略して起動を軽くする
app.disableHardwareAcceleration();

let mainWindow: BrowserWindow | null = null;

function resourcePath(...segs: string[]): string {
  const base = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "..");
  return path.join(base, "assets", ...segs);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1150,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: "⛏ MC Pack Updater",
    icon: resourcePath("icon.ico"),
    autoHideMenuBar: true,
    backgroundColor: "#f4f4f0",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  registerIpcHandlers(mainWindow, resourcePath);

  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
