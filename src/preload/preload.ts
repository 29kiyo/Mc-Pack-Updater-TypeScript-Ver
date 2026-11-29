import { contextBridge, ipcRenderer, webUtils } from "electron";

const api = {
  config: {
    load: () => ipcRenderer.invoke("config:load"),
    save: (data: unknown) => ipcRenderer.invoke("config:save", data),
  },
  dialog: {
    chooseFolder: () => ipcRenderer.invoke("dialog:chooseFolder"),
    chooseFile: (filters: Electron.FileFilter[]) => ipcRenderer.invoke("dialog:chooseFile", filters),
    saveFile: (defaultName: string) => ipcRenderer.invoke("dialog:saveFile", defaultName),
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
    openPath: (p: string) => ipcRenderer.invoke("shell:openPath", p),
    openApiGuide: () => ipcRenderer.invoke("shell:openApiGuide"),
  },
  app: {
    iconPath: (theme: "light" | "dark") => ipcRenderer.invoke("app:iconPath", theme),
  },
  fs: {
    readTextFile: (p: string) => ipcRenderer.invoke("fs:readTextFile", p),
    writeTextFile: (p: string, content: string) => ipcRenderer.invoke("fs:writeTextFile", p, content),
    removeFile: (p: string) => ipcRenderer.invoke("fs:removeFile", p),
  },
  undo: {
    list: () => ipcRenderer.invoke("undo:list"),
    revert: (id: string) => ipcRenderer.invoke("undo:revert", id),
  },
  health: {
    run: (dir: string, mcVer: string, loader: string) => ipcRenderer.invoke("health:run", dir, mcVer, loader),
  },
  drop: {
    // ドロップされた File からパスを得る（sandbox 有効時は webUtils 経由）
    pathFor: (file: unknown) => webUtils.getPathForFile(file as never),
    pathType: (p: string) => ipcRenderer.invoke("fs:pathType", p),
  },
  mc: {
    fetchVersions: () => ipcRenderer.invoke("mc:fetchVersions"),
  },
  dir: {
    load: (dir: string, ext: string) => ipcRenderer.invoke("dir:load", dir, ext),
    loadProfile: (base: string) => ipcRenderer.invoke("dir:loadProfile", base),
  },
  plugin: {
    loadDir: (dir: string) => ipcRenderer.invoke("plugin:loadDir", dir),
    versionOptions: (name: string, loaders?: string[]) => ipcRenderer.invoke("plugin:versionOptions", name, loaders),
  },
  mod: {
    versionOptions: (item: unknown, mcVer: string, loader: string, mrType: string) =>
      ipcRenderer.invoke("mod:versionOptions", item, mcVer, loader, mrType),
  },
  run: {
    cancel: () => ipcRenderer.invoke("run:cancel"),
    mod: (tasks: unknown, opt: unknown) => ipcRenderer.invoke("run:mod", tasks, opt),
    search: (items: unknown, opt: unknown) => ipcRenderer.invoke("run:search", items, opt),
    plugin: (plugins: unknown, opt: unknown) => ipcRenderer.invoke("run:plugin", plugins, opt),
    psearch: (items: unknown, outDir: string, loaderName: string, concurrency: number) => ipcRenderer.invoke("run:psearch", items, outDir, loaderName, concurrency),
    inspect: (folder: string) => ipcRenderer.invoke("run:inspect", folder),
  },
  on: {
    log: (cb: (p: any) => void) => ipcRenderer.on("log", (_e, p) => cb(p)),
    status: (cb: (p: string) => void) => ipcRenderer.on("status", (_e, p) => cb(p)),
    progress: (cb: (p: number) => void) => ipcRenderer.on("progress", (_e, p) => cb(p)),
    addItem: (cb: (p: any) => void) => ipcRenderer.on("add-item", (_e, p) => cb(p)),
    fatal: (cb: (p: string) => void) => ipcRenderer.on("fatal", (_e, p) => cb(p)),
    searchLog: (cb: (p: any) => void) => ipcRenderer.on("search-log", (_e, p) => cb(p)),
    searchItemStatus: (cb: (p: any) => void) => ipcRenderer.on("search-item-status", (_e, p) => cb(p)),
    pluginLog: (cb: (p: any) => void) => ipcRenderer.on("plugin-log", (_e, p) => cb(p)),
    psearchLog: (cb: (p: any) => void) => ipcRenderer.on("psearch-log", (_e, p) => cb(p)),
    psearchItemStatus: (cb: (p: any) => void) => ipcRenderer.on("psearch-item-status", (_e, p) => cb(p)),
    inspectRow: (cb: (p: any) => void) => ipcRenderer.on("inspect-row", (_e, p) => cb(p)),
    inspectDone: (cb: () => void) => ipcRenderer.on("inspect-done", () => cb()),
  },
};

contextBridge.exposeInMainWorld("api", api);

export type PreloadApi = typeof api;
