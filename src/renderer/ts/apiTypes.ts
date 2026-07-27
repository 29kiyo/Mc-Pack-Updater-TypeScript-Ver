export {};

declare global {
  interface Window {
    api: {
      config: { load: () => Promise<any>; save: (data: any) => Promise<void> };
      dialog: {
        chooseFolder: () => Promise<string | null>;
        chooseFile: (filters: { name: string; extensions: string[] }[]) => Promise<string | null>;
        saveFile: (defaultName: string) => Promise<string | null>;
      };
      shell: { openExternal: (url: string) => Promise<void>; openPath: (p: string) => Promise<void>; openApiGuide: () => Promise<void> };
      app: { iconPath: (theme: "light" | "dark") => Promise<string> };
      fs: {
        readTextFile: (p: string) => Promise<string>;
        writeTextFile: (p: string, content: string) => Promise<void>;
        removeFile: (p: string) => Promise<void>;
      };
      mc: { fetchVersions: () => Promise<string[]> };
      dir: { load: (dir: string, ext: string) => Promise<any[]>; loadProfile: (base: string) => Promise<Record<string, string>> };
      plugin: { loadDir: (dir: string) => Promise<any[]>; versionOptions: (name: string, loaders?: string[]) => Promise<any[]> };
      mod: { versionOptions: (item: any, mcVer: string, loader: string, mrType: string) => Promise<any[]> };
      run: {
        cancel: () => Promise<void>;
        mod: (tasks: any[], opt: any) => Promise<any>;
        search: (items: any[], opt: any) => Promise<any>;
        plugin: (plugins: any[], opt: any) => Promise<any>;
        psearch: (items: any[], outDir: string, loaderName: string, concurrency: number) => Promise<any>;
        inspect: (folder: string) => Promise<void>;
      };
      on: {
        log: (cb: (p: { key: string; msg: string; tag: string }) => void) => void;
        status: (cb: (p: string) => void) => void;
        progress: (cb: (p: number) => void) => void;
        addItem: (cb: (p: { key: string; item: any }) => void) => void;
        fatal: (cb: (p: string) => void) => void;
        searchLog: (cb: (p: { msg: string; tag: string }) => void) => void;
        searchItemStatus: (cb: (p: { iid: string; status: string }) => void) => void;
        pluginLog: (cb: (p: { msg: string; tag: string }) => void) => void;
        psearchLog: (cb: (p: { msg: string; tag: string }) => void) => void;
        psearchItemStatus: (cb: (p: { iid: string; status: string }) => void) => void;
        inspectRow: (cb: (p: { name: string; iid: string; loaders: string; tag: string }) => void) => void;
        inspectDone: (cb: () => void) => void;
      };
    };
  }
}
