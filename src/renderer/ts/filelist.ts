// ══════════════════════════════════════════════════════════════
// FileListPanel: ファイル一覧（チェック付きテーブル + 詳細サイドパネル）の汎用コンポーネント
// Mod / ResourcePack / Shader / 検索 / プラグイン の各一覧で共通利用する
//  - 名前などでの絞り込み（絞り込み中は「表示されている項目」だけが操作の対象になる）
//  - 列見出しクリックで並べ替え
// ══════════════════════════════════════════════════════════════

export interface FLColumn { key: string; label: string; width?: string; }
export interface FLItem { [k: string]: any; filename: string; }
export interface FLVersion { label: string; id: string; }

export interface ToolbarButton {
  label: string;
  onClick: () => void;
  title?: string;
  /** 主操作（強調表示）。1つの一覧に1つだけ */
  primary?: boolean;
  /** 実行中は無効にする（更新・ダウンロードなど） */
  needsIdle?: boolean;
}

export interface FileListPanelOptions {
  columns: FLColumn[];                 // 名前列の右に並べる追加列
  toolbarButtons: ToolbarButton[];
  withSidePanel?: boolean;
  verFetchFn?: (item: FLItem) => Promise<FLVersion[]>;
  statusColumn?: boolean;              // 検索系リスト用: 状態列を表示
  emptyText?: string;
}

const NAME_KEY = "__name";
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class FileListPanel {
  items: FLItem[] = [];
  private checked = new Map<string, boolean>();
  private rows = new Map<string, HTMLTableRowElement>();
  private boxes = new Map<string, HTMLInputElement>();
  private verOverrides = new Map<string, string>();
  private verListCache = new Map<string, FLVersion[]>();
  private currentIid: string | null = null;

  private filterText = "";
  private sortKey: string | null = null;
  private sortDir: 1 | -1 = 1;
  private headCells = new Map<string, HTMLTableCellElement>();

  private tbody: HTMLTableSectionElement;
  private table: HTMLTableElement;
  private emptyEl: HTMLElement;
  private selLabel: HTMLElement;
  private filterInput: HTMLInputElement;
  private headCheck: HTMLInputElement;
  private sideName?: HTMLElement;
  private sideMeta?: HTMLElement;
  private sideVerSelect?: HTMLSelectElement;
  private sideStatus?: HTMLElement;
  private sideFetchBtn?: HTMLButtonElement;

  constructor(private root: HTMLElement, private opts: FileListPanelOptions) {
    root.classList.add("filelist");
    root.innerHTML = "";

    // ── ツールバー: 左に絞り込みと選択数、右に操作ボタン ──
    const toolbar = el("div", "filelist-toolbar");
    this.filterInput = el("input", "filter-input");
    this.filterInput.type = "search";
    this.filterInput.placeholder = "名前で絞り込み";
    this.filterInput.setAttribute("aria-label", "名前で絞り込み");
    this.filterInput.spellcheck = false;
    this.filterInput.addEventListener("input", () => { this.filterText = this.filterInput.value.trim().toLowerCase(); this.applyFilter(); });
    this.filterInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.filterInput.value) { e.preventDefault(); e.stopPropagation(); this.filterInput.value = ""; this.filterText = ""; this.applyFilter(); }
    });
    this.selLabel = el("span", "filelist-sel-label");
    const spacer = el("div", "spacer");
    toolbar.append(this.filterInput, this.selLabel, spacer);
    for (const b of opts.toolbarButtons) {
      const btn = el("button", `btn${b.primary ? " btn-primary" : ""}`, b.label);
      btn.type = "button";
      if (b.title) btn.title = b.title;
      if (b.needsIdle) btn.dataset.needsIdle = "1";
      btn.addEventListener("click", b.onClick);
      toolbar.appendChild(btn);
    }
    root.appendChild(toolbar);

    // ── 本体（左: テーブル / 右: 詳細） ──
    const body = el("div", "filelist-body");
    root.appendChild(body);

    const tableWrap = el("div", "filelist-table-wrap");
    this.emptyEl = el("div", "empty");
    this.table = el("table", "tree");
    const thead = el("thead");
    const headRow = el("tr");
    const thCheck = el("th", "col-check");
    this.headCheck = el("input");
    this.headCheck.type = "checkbox";
    this.headCheck.title = "表示中の項目をすべて選択 / 解除";
    this.headCheck.setAttribute("aria-label", "すべて選択");
    this.headCheck.addEventListener("change", () => this.selectAll(this.headCheck.checked));
    thCheck.appendChild(this.headCheck);
    headRow.append(thCheck, this.makeSortableHead(NAME_KEY, "名前"));
    for (const c of opts.columns) {
      const th = this.makeSortableHead(c.key, c.label);
      if (c.width) th.style.width = c.width;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    this.tbody = el("tbody");
    // 行ごとにイベントを付けると、数百件の一覧でメモリと生成時間がかさむため、表全体で受けて振り分ける
    this.tbody.addEventListener("change", (e) => {
      const t = e.target as HTMLElement;
      if (!(t instanceof HTMLInputElement) || t.type !== "checkbox") return;
      const fn = t.closest("tr")?.dataset.fn;
      if (fn === undefined) return;
      this.checked.set(fn, t.checked);
      this.refresh();
    });
    this.tbody.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest(".col-check")) return;
      const fn = t.closest("tr")?.dataset.fn;
      if (fn !== undefined) this.selectRow(fn);
    });
    this.table.append(thead, this.tbody);
    tableWrap.append(this.emptyEl, this.table);
    body.appendChild(tableWrap);

    if (opts.withSidePanel) this.buildSidePanel(body);
    this.refresh();
  }

  // ── 並べ替え ─────────────────────────────────────────
  private makeSortableHead(key: string, label: string): HTMLTableCellElement {
    const th = el("th", "sortable");
    th.tabIndex = 0;
    th.setAttribute("role", "columnheader");
    th.setAttribute("aria-sort", "none");
    th.title = "クリックで並べ替え";
    const text = el("span", undefined, label);
    const mark = el("span", "sort-mark");
    th.append(text, mark);
    const toggle = () => this.setSort(key);
    th.addEventListener("click", toggle);
    th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    this.headCells.set(key, th);
    return th;
  }

  private setSort(key: string) {
    if (this.sortKey === key) this.sortDir = this.sortDir === 1 ? -1 : 1;
    else { this.sortKey = key; this.sortDir = 1; }
    this.applySort();
  }

  private sortValue(it: FLItem, key: string): string {
    if (key === NAME_KEY) return String(it.display_name || it.name || it.filename || "");
    return String(it[key] ?? "");
  }

  private applySort() {
    for (const [k, th] of this.headCells) {
      const active = k === this.sortKey;
      th.setAttribute("aria-sort", active ? (this.sortDir === 1 ? "ascending" : "descending") : "none");
      (th.querySelector(".sort-mark") as HTMLElement).textContent = active ? (this.sortDir === 1 ? " ▲" : " ▼") : "";
    }
    if (!this.sortKey) return;
    const key = this.sortKey, dir = this.sortDir;
    // 比較のたびに値を作り直さないよう、先に並べ替え用の値を作っておく
    const keyed = this.items.map(it => ({ it, k: this.sortValue(it, key) }));
    keyed.sort((a, b) => dir * collator.compare(a.k, b.k));
    const frag = document.createDocumentFragment();
    for (const { it } of keyed) { const tr = this.rows.get(it.filename); if (tr) frag.appendChild(tr); }
    this.tbody.appendChild(frag);
  }

  // ── 絞り込み ─────────────────────────────────────────
  private matches(it: FLItem): boolean {
    if (!this.filterText) return true;
    const hay = [it.display_name, it.name, it.filename, it.version, it.loader, it.mod_id].filter(Boolean).join(" ").toLowerCase();
    return this.filterText.split(/\s+/).every(w => hay.includes(w));
  }

  private applyFilter() {
    for (const it of this.items) {
      const tr = this.rows.get(it.filename);
      if (!tr) continue;
      const hide = !this.matches(it);
      if (tr.hidden !== hide) tr.hidden = hide; // 変わらない行は触らない（不要な再描画を避ける）
    }
    this.refresh();
  }

  private isVisible(it: FLItem): boolean {
    return !this.rows.get(it.filename)?.hidden;
  }

  focusFilter() { this.filterInput.focus(); this.filterInput.select(); }

  // ── 詳細パネル ───────────────────────────────────────
  private buildSidePanel(body: HTMLElement) {
    const side = el("aside", "side-panel");
    side.appendChild(el("h3", "side-title", "詳細"));
    this.sideName = el("div", "side-name", "一覧から選択してください");
    this.sideMeta = el("div", "side-meta");
    side.append(this.sideName, this.sideMeta);

    side.appendChild(el("label", "side-ver-lbl", "ダウンロードするバージョン"));
    this.sideVerSelect = el("select", "side-ver-select");
    this.sideVerSelect.add(new Option("最新", ""));
    this.sideVerSelect.disabled = true;
    this.sideVerSelect.addEventListener("change", () => this.onVerSelect());
    side.appendChild(this.sideVerSelect);

    this.sideFetchBtn = el("button", "btn", "バージョン一覧を取得");
    this.sideFetchBtn.type = "button";
    this.sideFetchBtn.disabled = true;
    this.sideFetchBtn.addEventListener("click", () => void this.fetchVersions());
    this.sideStatus = el("div", "side-status");
    side.append(this.sideFetchBtn, this.sideStatus);
    body.appendChild(side);
  }

  // ── 行の生成 ─────────────────────────────────────────
  populate(items: FLItem[]) {
    this.items = items.slice();
    this.checked.clear();
    this.rows.clear();
    this.boxes.clear();
    this.verOverrides.clear();
    this.verListCache.clear();
    this.tbody.innerHTML = "";
    this.resetSide();
    const frag = document.createDocumentFragment();
    for (const it of this.items) frag.appendChild(this.renderRow(it, true));
    this.tbody.appendChild(frag);
    this.applySort();
    this.applyFilter();
  }

  addItem(item: FLItem, checked = true) {
    if (this.rows.has(item.filename)) return;
    this.items.push(item);
    this.tbody.appendChild(this.renderRow(item, checked));
    this.applySort();
    this.applyFilter();
  }

  private renderRow(it: FLItem, checked: boolean): HTMLTableRowElement {
    const tr = el("tr");
    tr.dataset.fn = it.filename;
    this.rows.set(it.filename, tr);
    this.checked.set(it.filename, checked);

    const tdCheck = el("td", "col-check");
    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = checked;
    cb.setAttribute("aria-label", `${it.display_name || it.name || it.filename} を選択`);
    this.boxes.set(it.filename, cb);
    tdCheck.appendChild(cb);
    tr.appendChild(tdCheck);

    const tdName = el("td", "name-cell", it.display_name || it.name || it.filename);
    tdName.title = it.filename;
    tr.appendChild(tdName);

    for (const col of this.opts.columns) {
      const td = el("td", undefined, String(it[col.key] ?? ""));
      if (col.key === "status") td.dataset.role = "status";
      tr.appendChild(td);
    }
    return tr;
  }

  setItemStatus(filename: string, status: string) {
    const it = this.items.find(i => i.filename === filename);
    if (it) it.status = status;
    const td = this.rows.get(filename)?.querySelector('td[data-role="status"]');
    if (td) td.textContent = status;
  }

  // ── 詳細パネル（選択行） ─────────────────────────────
  private resetSide() {
    this.currentIid = null;
    if (!this.sideName) return;
    this.sideName.textContent = "一覧から選択してください";
    this.sideMeta!.textContent = "";
    this.setVersionOptions([], "");
    this.sideVerSelect!.disabled = true;
    this.sideFetchBtn!.disabled = true;
    this.setSideStatus("", "");
  }

  private setSideStatus(text: string, cls: "" | "ok" | "warn" | "err") {
    if (!this.sideStatus) return;
    this.sideStatus.textContent = text;
    this.sideStatus.className = `side-status${cls ? ` is-${cls}` : ""}`;
  }

  private setVersionOptions(versions: FLVersion[], selected: string) {
    const sel = this.sideVerSelect;
    if (!sel) return;
    sel.innerHTML = "";
    sel.add(new Option("最新", ""));
    for (const v of versions) sel.add(new Option(v.label, v.id));
    sel.value = selected;
    if (sel.value !== selected) sel.value = "";
  }

  private selectRow(filename: string) {
    if (this.currentIid === filename) return;
    if (this.currentIid) this.rows.get(this.currentIid)?.classList.remove("selected");
    this.currentIid = filename;
    this.rows.get(filename)?.classList.add("selected");
    const item = this.items.find(i => i.filename === filename);
    if (!item || !this.sideName) return;

    this.sideName.textContent = item.display_name || item.name || filename;
    const meta = [item.version ? `現在: ${item.version}` : "", item.loader || ""].filter(Boolean).join(" / ");
    this.sideMeta!.textContent = meta;
    this.sideFetchBtn!.disabled = !this.opts.verFetchFn;
    this.sideVerSelect!.disabled = false;

    const cached = this.verListCache.get(filename);
    const override = this.verOverrides.get(filename) ?? "";
    if (cached) {
      this.setVersionOptions(cached, override);
      this.setSideStatus(override ? `${cached.find(v => v.id === override)?.label ?? override} を使用` : `${cached.length} 件取得済み（最新を使用）`, "ok");
    } else {
      this.setVersionOptions([], "");
      this.setSideStatus(this.opts.verFetchFn ? "必要なら「バージョン一覧を取得」で指定できます" : "", "");
    }
  }

  private async fetchVersions() {
    if (!this.currentIid || !this.opts.verFetchFn || !this.sideVerSelect) return;
    const iid = this.currentIid;
    const item = this.items.find(i => i.filename === iid);
    if (!item) return;
    this.setSideStatus("取得中...", "warn");
    this.sideVerSelect.disabled = true;
    this.sideFetchBtn!.disabled = true;
    let versions: FLVersion[] | null = null;
    let failure = "";
    try {
      versions = await this.opts.verFetchFn(item);
      this.verListCache.set(iid, versions);
    } catch (e: any) {
      failure = e?.message ? String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "";
    }
    if (this.currentIid !== iid) return;
    this.sideVerSelect.disabled = false;
    this.sideFetchBtn!.disabled = false;
    if (!versions) { this.setSideStatus(`取得に失敗しました${failure ? `（${failure}）` : ""}`, "err"); return; }
    this.setVersionOptions(versions, this.verOverrides.get(iid) ?? "");
    this.setSideStatus(versions.length ? `${versions.length} 件取得` : "対応するバージョンがありません", versions.length ? "ok" : "warn");
  }

  private onVerSelect() {
    if (!this.currentIid || !this.sideVerSelect) return;
    const val = this.sideVerSelect.value;
    if (!val) {
      this.verOverrides.delete(this.currentIid);
      this.setSideStatus("最新を使用", "ok");
    } else {
      this.verOverrides.set(this.currentIid, val);
      const label = this.verListCache.get(this.currentIid)?.find(v => v.id === val)?.label ?? val;
      this.setSideStatus(`${label} を使用`, "ok");
    }
  }

  getVersionOverride(filename: string): string | null {
    return this.verOverrides.get(filename) || null;
  }

  // ── 選択 ─────────────────────────────────────────────
  /** チェック済みで、かつ（絞り込み中は）表示されている項目。見えていない項目は操作の対象にしない */
  getSelected(): FLItem[] {
    return this.items.filter(it => this.checked.get(it.filename) && this.isVisible(it));
  }

  removeSelected() {
    const selected = new Set(this.getSelected().map(i => i.filename));
    for (const fn of selected) {
      this.rows.get(fn)?.remove();
      this.rows.delete(fn);
      this.boxes.delete(fn);
      this.checked.delete(fn);
      this.verOverrides.delete(fn);
      this.verListCache.delete(fn);
      if (this.currentIid === fn) this.resetSide();
    }
    this.items = this.items.filter(it => !selected.has(it.filename));
    this.refresh();
  }

  /** 表示中の項目だけを選択 / 解除する */
  selectAll(v: boolean) {
    for (const it of this.items) {
      if (!this.isVisible(it)) continue;
      this.checked.set(it.filename, v);
      const cb = this.boxes.get(it.filename);
      if (cb) cb.checked = v;
    }
    this.refresh();
  }

  /** 指定した項目だけを選択状態にする（失敗した項目の再試行用）。絞り込みは解除する */
  selectOnly(filenames: Set<string>) {
    if (this.filterText) { this.filterInput.value = ""; this.filterText = ""; this.applyFilter(); }
    for (const it of this.items) {
      const on = filenames.has(it.filename);
      this.checked.set(it.filename, on);
      const cb = this.boxes.get(it.filename);
      if (cb) cb.checked = on;
    }
    this.refresh();
  }

  /** 件数表示・全選択チェック・空表示を現在の状態に合わせる */
  private refresh() {
    const total = this.items.length;
    const visible = this.items.filter(it => this.isVisible(it));
    const sel = visible.filter(it => this.checked.get(it.filename)).length;
    const filtering = !!this.filterText;
    this.selLabel.textContent = !total ? ""
      : filtering ? `${visible.length} 件表示中・${sel} 件を選択（全 ${total} 件）`
      : `${total} 件中 ${sel} 件を選択`;
    this.headCheck.checked = visible.length > 0 && sel === visible.length;
    this.headCheck.indeterminate = sel > 0 && sel < visible.length;
    this.headCheck.disabled = visible.length === 0;
    this.emptyEl.textContent = !total
      ? (this.opts.emptyText ?? "まだ読み込まれていません。「設定」タブでフォルダを指定して「読み込む」を押してください。")
      : "絞り込みに一致する項目がありません。";
    this.emptyEl.hidden = visible.length > 0;
    this.table.hidden = visible.length === 0;
  }
}
