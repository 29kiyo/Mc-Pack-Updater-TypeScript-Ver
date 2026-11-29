import type { ResultEntry, HealthReport, UndoSessionInfo } from "./types";

// ══════════════════════════════════════════════════════════════
// 確認・結果・元に戻す、などのダイアログ（ui.ts の簡易ダイアログとは別に、表を表示できる大きいもの）
// ══════════════════════════════════════════════════════════════

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 重なって開いたとき、Esc は一番上のダイアログだけを閉じる
const stack: Array<{ close: () => void }> = [];
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && stack.length) {
    e.preventDefault();
    e.stopPropagation();
    stack[stack.length - 1].close();
  }
}, true);

interface Modal {
  box: HTMLElement; body: HTMLElement; actions: HTMLElement;
  close: () => void; onClose: (cb: () => void) => void;
}

function openModal(title: string, wide = false): Modal {
  const prevFocus = document.activeElement as HTMLElement | null;
  const overlay = h("div", "modal-overlay");
  const box = h("div", `modal${wide ? " modal-wide" : ""}`);
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  const titleEl = h("h2", undefined, title);
  const body = h("div", "modal-body");
  const actions = h("div", "modal-actions");
  box.append(titleEl, body, actions);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  let closed = false;
  let cb: (() => void) | null = null;
  const entry = {
    close: () => {
      if (closed) return;
      closed = true;
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      overlay.remove();
      prevFocus?.focus?.();
      cb?.();
    },
  };
  stack.push(entry);
  return { box, body, actions, close: entry.close, onClose: (f) => { cb = f; } };
}

function btn(label: string, cls = "btn"): HTMLButtonElement {
  const b = h("button", cls, label);
  b.type = "button";
  return b;
}

function table(headers: string[], cls = "dlg-table"): { table: HTMLTableElement; tbody: HTMLTableSectionElement } {
  const t = h("table", cls);
  const thead = h("thead");
  const tr = h("tr");
  for (const x of headers) tr.appendChild(h("th", undefined, x));
  thead.appendChild(tr);
  const tbody = h("tbody");
  t.append(thead, tbody);
  return { table: t, tbody };
}

// ── 確認ダイアログ（はい / いいえ） ────────────────────────
export function showConfirm(title: string, message: string, confirmLabel: string, danger = false): Promise<boolean> {
  return new Promise(resolve => {
    const m = openModal(title);
    m.body.appendChild(h("p", "dlg-text", message));
    const cancel = btn("キャンセル");
    const ok = btn(confirmLabel, danger ? "btn btn-danger" : "btn btn-primary");
    m.actions.append(cancel, ok);
    let result = false;
    m.onClose(() => resolve(result));
    cancel.addEventListener("click", () => m.close());
    ok.addEventListener("click", () => { result = true; m.close(); });
    (danger ? cancel : ok).focus();
  });
}

// ── 更新前の確認画面 ─────────────────────────────────────
// 設定で選んだ「Minecraft のバージョン」と「ローダー」などに間違いがないかを、実行の前に確認させる。
export interface TargetFact { label: string; value: string; strong?: boolean; }

export function showTargetConfirm(o: { title: string; facts: TargetFact[]; notes?: string[]; confirmLabel: string }): Promise<boolean> {
  return new Promise(resolve => {
    const m = openModal(o.title);
    m.body.appendChild(h("p", "dlg-text", "次の設定で更新します。間違いがないか確認してください。"));
    const dl = h("dl", "dlg-facts");
    for (const f of o.facts) {
      dl.appendChild(h("dt", undefined, f.label));
      dl.appendChild(h("dd", f.strong ? "strong" : undefined, f.value));
    }
    m.body.appendChild(dl);
    for (const n of o.notes ?? []) m.body.appendChild(h("p", "dlg-note", n));

    const cancel = btn("キャンセル");
    const ok = btn(o.confirmLabel, "btn btn-primary");
    m.actions.append(cancel, ok);
    let result = false;
    m.onClose(() => resolve(result));
    cancel.addEventListener("click", () => m.close());
    ok.addEventListener("click", () => { result = true; m.close(); });
    ok.focus();
  });
}

// ── 結果表 ───────────────────────────────────────────────
export interface ResultDialogOptions {
  title: string;
  entries: ResultEntry[];
  cancelled: boolean;
  health: HealthReport | null;
  undoSessionId: string | null;
  onUndo: (id: string) => Promise<void>;
  onRetry?: (failed: ResultEntry[]) => void;
  onOpen: (url: string) => void;
  /** バックアップモードで保存した場所（元のファイルは変更していない）。undoSessionId の代わりに案内する */
  backupOutDir?: string | null;
  onOpenPath?: (p: string) => void;
}

const STATUS_LABEL: Record<ResultEntry["status"], string> = { ok: "成功", latest: "変更なし", fail: "失敗" };
const KIND_LABEL: Record<string, string> = {
  duplicate: "重複", "missing-dependency": "前提不足", "loader-mismatch": "ローダー違い", "mc-version": "MCバージョン", unreadable: "読み取り不可",
};

export function showResultDialog(o: ResultDialogOptions): Promise<void> {
  return new Promise(resolve => {
    const ok = o.entries.filter(e => e.status === "ok").length;
    const latest = o.entries.filter(e => e.status === "latest").length;
    const failed = o.entries.filter(e => e.status === "fail");
    const m = openModal(o.cancelled ? `${o.title}（途中で中止しました）` : o.title, true);
    m.onClose(() => resolve());

    const chips = h("div", "chips");
    chips.append(h("span", "chip chip-ok", `成功 ${ok} 件`));
    if (latest) chips.append(h("span", "chip", `変更なし ${latest} 件`));
    chips.append(h("span", `chip${failed.length ? " chip-err" : ""}`, `失敗 ${failed.length} 件`));
    m.body.appendChild(chips);
    if (o.backupOutDir) {
      m.body.appendChild(h("p", "dlg-note", `バックアップモード: 元のファイルは変更していません（そのため「元に戻す」は不要です）。更新後のファイルの保存先:\n${o.backupOutDir}`));
    } else if (!o.undoSessionId && o.entries.length && !o.cancelled) {
      m.body.appendChild(h("p", "hint", "ファイルの追加・取り除きがなかったため、元に戻す対象の変更はありません。"));
    }

    // ── タブ（結果 / 健全性チェック） ──
    const issues = o.health?.issues ?? [];
    const tabs = h("div", "dlg-tabs");
    const tabResult = btn("結果", "dlg-tab active");
    tabs.appendChild(tabResult);
    let tabHealth: HTMLButtonElement | null = null;
    if (o.health) {
      const errCount = issues.filter(i => i.severity === "error").length;
      tabHealth = btn(issues.length ? `健全性チェック（${issues.length} 件の問題）` : "健全性チェック（問題なし）", `dlg-tab${errCount ? " has-error" : ""}`);
      tabs.appendChild(tabHealth);
    }
    if (o.health) m.body.appendChild(tabs);

    // ── 結果パネル ──
    const resultPanel = h("div", "dlg-panel");
    const bar = h("div", "dlg-toolbar");
    const onlyFail = h("input");
    onlyFail.type = "checkbox";
    onlyFail.id = "dlg-only-fail";
    onlyFail.checked = failed.length > 0;
    const onlyLbl = h("label", "chk-inline");
    onlyLbl.append(onlyFail, document.createTextNode("失敗した項目だけ表示"));
    if (failed.length && failed.length < o.entries.length) bar.appendChild(onlyLbl);
    resultPanel.appendChild(bar);

    const wrap = h("div", "dlg-table-wrap");
    const { table: rt, tbody: rb } = table(["状態", "名前", "内容", ""]);
    const renderRows = () => {
      rb.innerHTML = "";
      const rows = onlyFail.checked && failed.length < o.entries.length ? failed : o.entries;
      for (const e of rows) {
        const tr = h("tr", `is-${e.status}`);
        const st = h("td");
        st.appendChild(h("span", `badge badge-${e.status}`, STATUS_LABEL[e.status]));
        const act = h("td", "col-act");
        if (e.url) {
          const open = btn(e.status === "fail" ? "ページを開く" : "開く", "btn btn-sm btn-ghost");
          open.addEventListener("click", () => o.onOpen(e.url!));
          act.appendChild(open);
        }
        tr.append(st, h("td", "col-name", e.name), h("td", undefined, e.detail), act);
        rb.appendChild(tr);
      }
      if (!rows.length) {
        const tr = h("tr");
        const td = h("td", "dlg-empty", "表示する項目がありません");
        td.colSpan = 4;
        tr.appendChild(td);
        rb.appendChild(tr);
      }
    };
    onlyFail.addEventListener("change", renderRows);
    renderRows();
    wrap.appendChild(rt);
    resultPanel.appendChild(wrap);
    m.body.appendChild(resultPanel);

    // ── 健全性チェックのパネル ──
    const healthPanel = h("div", "dlg-panel");
    healthPanel.hidden = true;
    if (o.health) {
      healthPanel.appendChild(h("p", "dlg-text", `${o.health.dir}\n${o.health.scanned} 個のjarを調べました。`));
      if (!issues.length) {
        healthPanel.appendChild(h("p", "dlg-ok", "問題は見つかりませんでした。"));
      } else {
        const hw = h("div", "dlg-table-wrap");
        const { table: ht, tbody: hb } = table(["重大度", "種類", "ファイル", "内容"]);
        for (const i of issues) {
          const tr = h("tr", i.severity === "error" ? "is-fail" : "");
          const sev = h("td");
          sev.appendChild(h("span", `badge badge-${i.severity}`, i.severity === "error" ? "要対応" : "注意"));
          tr.append(sev, h("td", undefined, KIND_LABEL[i.kind] ?? i.kind), h("td", "col-name", i.file), h("td", undefined, i.message));
          hb.appendChild(tr);
        }
        hw.appendChild(ht);
        healthPanel.appendChild(hw);
      }
    }
    m.body.appendChild(healthPanel);

    const show = (health: boolean) => {
      resultPanel.hidden = health;
      healthPanel.hidden = !health;
      tabResult.classList.toggle("active", !health);
      tabHealth?.classList.toggle("active", health);
    };
    tabResult.addEventListener("click", () => show(false));
    tabHealth?.addEventListener("click", () => show(true));
    // 失敗がなく健全性の問題だけある場合は、最初から問題の方を見せる
    if (o.health && issues.length && !failed.length) show(true);

    // 健全性チェックだけを表示する場合（結果の項目がない）は、結果の部分を外して問題の一覧だけにする
    if (o.entries.length === 0 && o.health) {
      chips.remove();
      tabs.remove();
      resultPanel.remove();
      healthPanel.hidden = false;
    }

    // ── 下部ボタン ──
    if (o.undoSessionId) {
      const undo = btn("この更新を元に戻す", "btn btn-ghost");
      undo.addEventListener("click", async () => {
        undo.disabled = true;
        try { await o.onUndo(o.undoSessionId!); undo.textContent = "元に戻しました"; }
        catch { undo.disabled = false; }
      });
      m.actions.appendChild(undo);
    }
    if (failed.length && o.onRetry) {
      const retry = btn(`失敗した ${failed.length} 件を再試行`);
      retry.addEventListener("click", () => { m.close(); o.onRetry!(failed); });
      m.actions.appendChild(retry);
    }
    if (o.backupOutDir && o.onOpenPath) {
      const openDir = btn("保存先を開く", "btn btn-ghost");
      openDir.addEventListener("click", () => o.onOpenPath!(o.backupOutDir!));
      m.actions.appendChild(openDir);
    }
    m.actions.appendChild(h("div", "spacer"));
    const close = btn("閉じる", "btn btn-primary");
    close.addEventListener("click", () => m.close());
    m.actions.appendChild(close);
    close.focus();
  });
}

// ── 元に戻す（記録の一覧から選ぶ） ──────────────────────────
export function showUndoPicker(
  sessions: UndoSessionInfo[],
  onRevert: (id: string) => Promise<string>,
): Promise<void> {
  return new Promise(resolve => {
    const m = openModal("更新を元に戻す", true);
    m.onClose(() => resolve());
    m.body.appendChild(h("p", "dlg-text", "元に戻したい更新を選んでください。追加したファイルは削除され、取り除いた・置き換えたファイルは元の場所へ戻ります。"));
    const wrap = h("div", "dlg-table-wrap");
    const { table: t, tbody } = table(["日時", "内容", "変更", ""]);
    const fmt = (iso: string) => new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    for (const s of sessions) {
      const tr = h("tr");
      const act = h("td", "col-act");
      const b = btn("元に戻す", "btn btn-sm");
      const msg = h("span", "dlg-inline");
      b.addEventListener("click", async () => {
        if (!await showConfirm("元に戻しますか？", `「${s.label}」を取り消します。\n追加したファイルは削除され、取り除いたファイルは元の場所へ戻ります。`, "元に戻す", true)) return;
        b.disabled = true;
        try { msg.textContent = await onRevert(s.id); b.remove(); }
        catch (e) { msg.textContent = e instanceof Error ? e.message : String(e); b.disabled = false; }
      });
      act.append(b, msg);
      tr.append(h("td", undefined, fmt(s.createdAt)), h("td", "col-name", s.label),
        h("td", undefined, `追加 ${s.added} / 取り除き・置換 ${s.moved + s.overwritten}`), act);
      tbody.appendChild(tr);
    }
    wrap.appendChild(t);
    m.body.appendChild(wrap);
    m.body.appendChild(h("p", "hint", "直近 10 回分の更新を保存しています。"));
    const close = btn("閉じる", "btn btn-primary");
    close.addEventListener("click", () => m.close());
    m.actions.append(h("div", "spacer"), close);
    close.focus();
  });
}

// ── ドラッグ＆ドロップ中の案内表示 ────────────────────────
export function setDropOverlay(visible: boolean, text = "") {
  const el = document.getElementById("drop-overlay");
  if (!el) return;
  el.hidden = !visible;
  const label = el.querySelector(".drop-text");
  if (label) label.textContent = text;
}
