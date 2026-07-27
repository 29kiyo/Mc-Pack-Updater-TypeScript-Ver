// ══════════════════════════════════════════════════════════════
// FileListPanel: mod_updater.py の FileListPanel (Treeview+サイドパネル) を
// HTML <table> + サイドパネル div で再現した汎用コンポーネント
// ══════════════════════════════════════════════════════════════

export interface FLColumn { key: string; label: string; width?: string; }
export interface FLItem { [k: string]: any; filename: string; }

export interface FileListPanelOptions {
  columns: FLColumn[];                 // name列以降の追加列（filename は必ず先頭で id として使用）
  toolbarButtons: Array<{ label: string; onClick: () => void; title?: string }>;
  withSidePanel?: boolean;
  verFetchFn?: (item: FLItem) => Promise<Array<{ label: string; id: string }>>;
  statusColumn?: boolean;              // 検索系リスト用: 状態列を表示
}

export class FileListPanel {
  items: FLItem[] = [];
  private verOverrides = new Map<string, string | null>();
  private verListCache = new Map<string, Array<{ label: string; id: string }>>();
  private currentIid: string | null = null;
  private tbody: HTMLTableSectionElement;
  private selLabel: HTMLElement;
  private sideName?: HTMLElement;
  private sideVerSelect?: HTMLSelectElement;
  private sideStatus?: HTMLElement;

  constructor(private root: HTMLElement, private opts: FileListPanelOptions) {
    root.classList.add("filelist");
    root.innerHTML = "";

    // ツールバー
    const toolbar = document.createElement("div");
    toolbar.className = "filelist-toolbar";
    const mkBtn = (label: string, title: string | undefined, cb: () => void) => {
      const b = document.createElement("button");
      b.className = "btn"; b.textContent = label; if (title) b.title = title;
      b.onclick = cb; return b;
    };
    toolbar.appendChild(mkBtn("全選択", undefined, () => this.selectAll(true)));
    toolbar.appendChild(mkBtn("全解除", undefined, () => this.selectAll(false)));
    const sep = document.createElement("div"); sep.className = "sep"; toolbar.appendChild(sep);
    for (const b of opts.toolbarButtons) toolbar.appendChild(mkBtn(b.label, b.title, b.onClick));
    this.selLabel = document.createElement("span");
    this.selLabel.className = "filelist-sel-label";
    toolbar.appendChild(this.selLabel);
    root.appendChild(toolbar);

    // 本体（左: テーブル / 右: サイドパネル）
    const body = document.createElement("div");
    body.className = "filelist-body";
    root.appendChild(body);

    const tableWrap = document.createElement("div");
    tableWrap.className = "filelist-table-wrap";
    const table = document.createElement("table");
    table.className = "tree";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    headRow.innerHTML = `<th style="width:34px">✔</th><th>名前</th>` +
      opts.columns.map(c => `<th${c.width ? ` style="width:${c.width}"` : ""}>${c.label}</th>`).join("");
    thead.appendChild(headRow);
    table.appendChild(thead);
    this.tbody = document.createElement("tbody");
    table.appendChild(this.tbody);
    tableWrap.appendChild(table);
    body.appendChild(tableWrap);

    if (opts.withSidePanel) {
      const side = document.createElement("div");
      side.className = "side-panel";
      side.innerHTML = `
        <div class="side-title">📋 詳細</div>
        <div class="side-sel-lbl">選択中:</div>
        <div class="side-name">—</div>
        <div class="side-sep"></div>
        <div class="side-ver-lbl">バージョン:</div>
        <select class="side-ver-select"><option>最新</option></select>
        <div class="side-status"></div>
      `;
      const fetchBtn = document.createElement("button");
      fetchBtn.className = "btn"; fetchBtn.textContent = "🔄 バージョン取得";
      fetchBtn.onclick = () => this.fetchVersions();
      side.appendChild(fetchBtn);
      body.appendChild(side);

      this.sideName = side.querySelector(".side-name") as HTMLElement;
      this.sideVerSelect = side.querySelector(".side-ver-select") as HTMLSelectElement;
      this.sideStatus = side.querySelector(".side-status") as HTMLElement;
      this.sideVerSelect.addEventListener("change", () => this.onVerSelect());
    }
  }

  private rowId(filename: string) { return `fl_${CSS.escape(filename)}`; }

  populate(items: FLItem[]) {
    this.items = items.slice();
    this.verOverrides.clear();
    this.verListCache.clear();
    this.currentIid = null;
    this.tbody.innerHTML = "";
    if (this.sideName) this.sideName.textContent = "—";
    if (this.sideVerSelect) this.sideVerSelect.innerHTML = "<option>最新</option>";
    if (this.sideStatus) this.sideStatus.textContent = "";
    const frag = document.createDocumentFragment();
    for (const it of items) this.renderRow(it, true, frag);
    this.tbody.appendChild(frag);
    this.updateLabel();
  }

  addItem(item: FLItem, checked = true) {
    if (this.items.find(i => i.filename === item.filename)) return;
    this.items.push(item);
    this.renderRow(item, checked);
    this.updateLabel();
  }

  private renderRow(it: FLItem, checked = true, appendTo?: DocumentFragment) {
    const tr = document.createElement("tr");
    tr.id = this.rowId(it.filename);
    tr.dataset.filename = it.filename;

    const chkTd = document.createElement("td");
    chkTd.className = "chk-cell";
    chkTd.textContent = checked ? "☑" : "☐";
    chkTd.onclick = () => {
      chkTd.textContent = chkTd.textContent === "☑" ? "☐" : "☑";
      this.updateLabel();
    };
    tr.appendChild(chkTd);

    const nameTd = document.createElement("td");
    nameTd.className = "name-cell";
    nameTd.textContent = it.display_name || it.name || it.filename;
    nameTd.onclick = () => this.selectRow(it.filename);
    tr.appendChild(nameTd);

    for (const col of this.opts.columns) {
      const td = document.createElement("td");
      if (col.key === "status") { td.dataset.role = "status"; }
      td.textContent = it[col.key] ?? "";
      td.onclick = () => this.selectRow(it.filename);
      tr.appendChild(td);
    }
    (appendTo ?? this.tbody).appendChild(tr);
  }

  setItemStatus(filename: string, status: string) {
    const tr = document.getElementById(this.rowId(filename));
    if (!tr) return;
    const statusTd = tr.querySelector('td[data-role="status"]');
    if (statusTd) statusTd.textContent = status;
  }

  private selectRow(filename: string) {
    if (this.currentIid === filename) return;
    this.currentIid = filename;
    Array.from(this.tbody.children).forEach(tr => (tr as HTMLElement).classList.toggle("selected", (tr as HTMLElement).dataset.filename === filename));
    const item = this.items.find(i => i.filename === filename);
    if (!item || !this.sideName || !this.sideVerSelect || !this.sideStatus) return;
    this.sideName.textContent = item.display_name || item.name || filename;
    const cachedVersions = this.verListCache.get(filename);
    const override = this.verOverrides.get(filename);
    if (cachedVersions) {
      // このアイテムは取得済み → バージョン一覧と選択状態を復元する
      this.sideVerSelect.innerHTML = "<option>最新</option>" + cachedVersions.map(v => `<option value="${v.id}">${v.label}</option>`).join("");
      this.sideVerSelect.value = override ?? "最新";
      this.sideVerSelect.disabled = false;
      if (override) {
        const label = cachedVersions.find(v => v.id === override)?.label ?? override;
        this.sideStatus.textContent = `✅ ${label} を選択`;
      } else {
        this.sideStatus.textContent = `✅ ${cachedVersions.length} 件取得済み（最新でDL）`;
      }
      this.sideStatus.className = "side-status status-txt grn";
    } else {
      this.sideVerSelect.innerHTML = "<option>最新</option>";
      this.sideVerSelect.value = "最新";
      this.sideStatus.textContent = "← 取得ボタンでバージョン一覧を取得";
      this.sideStatus.className = "side-status";
    }
  }

  private async fetchVersions() {
    if (!this.currentIid || !this.opts.verFetchFn || !this.sideStatus || !this.sideVerSelect) return;
    const item = this.items.find(i => i.filename === this.currentIid);
    if (!item) return;
    const iid = this.currentIid;
    this.sideStatus.textContent = "🔄 取得中...";
    this.sideStatus.className = "side-status status-txt yel";
    this.sideVerSelect.disabled = true;
    try {
      const versions = await this.opts.verFetchFn(item);
      this.verListCache.set(iid, versions);
      this.sideVerSelect.innerHTML = "<option>最新</option>" + versions.map(v => `<option value="${v.id}">${v.label}</option>`).join("");
      this.sideVerSelect.disabled = false;
      const cur = this.verOverrides.get(iid);
      this.sideVerSelect.value = cur ?? "最新";
      if (versions.length) {
        this.sideStatus.textContent = `✅ ${versions.length} 件取得`;
        this.sideStatus.className = "side-status status-txt grn";
      } else {
        this.sideStatus.textContent = "⚠ バージョンなし";
        this.sideStatus.className = "side-status status-txt red";
      }
    } catch {
      this.sideStatus.textContent = "取得失敗";
      this.sideStatus.className = "side-status status-txt red";
      this.sideVerSelect.disabled = false;
    }
  }

  private onVerSelect() {
    if (!this.currentIid || !this.sideVerSelect || !this.sideStatus) return;
    const val = this.sideVerSelect.value;
    if (val === "最新") {
      this.verOverrides.delete(this.currentIid);
      this.sideStatus.textContent = "✅ 最新でDL";
    } else {
      this.verOverrides.set(this.currentIid, val);
      const label = this.verListCache.get(this.currentIid)?.find(v => v.id === val)?.label ?? val;
      this.sideStatus.textContent = `✅ ${label} を選択`;
    }
    this.sideStatus.className = "side-status status-txt grn";
  }

  getVersionOverride(filename: string): string | null {
    return this.verOverrides.get(filename) ?? null;
  }

  getSelected(): FLItem[] {
    return this.items.filter(it => {
      const tr = document.getElementById(this.rowId(it.filename));
      return tr && tr.querySelector(".chk-cell")?.textContent === "☑";
    });
  }

  removeSelected() {
    const selected = this.getSelected();
    for (const it of selected) {
      const tr = document.getElementById(this.rowId(it.filename));
      tr?.remove();
      this.verOverrides.delete(it.filename);
      this.verListCache.delete(it.filename);
      if (this.currentIid === it.filename) {
        this.currentIid = null;
        if (this.sideName) this.sideName.textContent = "—";
      }
    }
    this.items = this.items.filter(it => !selected.includes(it));
    this.updateLabel();
  }

  selectAll(v: boolean) {
    Array.from(this.tbody.querySelectorAll(".chk-cell")).forEach(td => (td.textContent = v ? "☑" : "☐"));
    this.updateLabel();
  }

  private updateLabel() {
    const total = this.items.length;
    const sel = this.getSelected().length;
    this.selLabel.textContent = `${sel} / ${total} 件選択`;
  }
}
