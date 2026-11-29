// ── タブ切替 ────────────────────────────────────────────────
// button.tab[data-tab="<panelId>"] を持つ nav 要素を初期化する。
// キーボード操作（矢印 / Home / End）と ARIA 属性に対応。
export function initTabbar(barId: string) {
  const bar = document.getElementById(barId);
  if (!bar) return;
  const tabs = Array.from(bar.querySelectorAll<HTMLButtonElement>(".tab"));
  bar.setAttribute("role", "tablist");
  tabs.forEach(btn => {
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(btn.classList.contains("active")));
    btn.tabIndex = btn.classList.contains("active") ? 0 : -1;
    btn.addEventListener("click", () => selectTab(barId, btn.dataset.tab!));
  });
  bar.addEventListener("keydown", (e) => {
    const idx = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    tabs[next].focus();
    selectTab(barId, tabs[next].dataset.tab!);
  });
}

export function selectTab(barId: string, panelId: string) {
  const bar = document.getElementById(barId);
  if (!bar) return;
  const tabs = Array.from(bar.querySelectorAll<HTMLButtonElement>(".tab"));
  tabs.forEach(b => {
    const on = b.dataset.tab === panelId;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  });
  for (const b of tabs) {
    const el = document.getElementById(b.dataset.tab!);
    if (el) el.classList.toggle("active", b.dataset.tab === panelId);
  }
  // 非表示中に追記されたログは位置が計算されないため、表示された時点で末尾へ寄せる
  const shown = document.getElementById(panelId);
  shown?.querySelectorAll<HTMLElement>(".logbox").forEach(scrollLogToEnd);
}

// ── ログボックス ──────────────────────────────────────────
const MAX_LOG_LINES = 2000; // 長時間実行してもDOMが肥大化して重くならないよう上限を設ける
const logBoxes: Record<string, HTMLElement> = {};

function scrollLogToEnd(box: HTMLElement) {
  if (box.dataset.stick !== "0") box.scrollTop = box.scrollHeight;
}

export function registerLogBox(key: string, el: HTMLElement) {
  logBoxes[key] = el;
  // ユーザーが上へスクロールしている間は、新しい行が来ても勝手に末尾へ飛ばさない
  el.addEventListener("scroll", () => {
    if (el.clientHeight === 0) return;
    el.dataset.stick = el.scrollTop + el.clientHeight >= el.scrollHeight - 8 ? "1" : "0";
  });
}

// ログは1行ごとに画面を更新すると、大量に出たときに描画と再計算が追いつかず重くなる。
// 短い間隔でためておき、まとめて1回で描画する。
const LOG_FLUSH_MS = 40;
const queued: Array<[string, string, string]> = [];
let flushTimer: number | undefined;

function flushLogs() {
  flushTimer = undefined;
  const batch = queued.splice(0);
  if (!batch.length) return;
  const perKey = new Map<string, Array<[string, string]>>();
  for (const [key, msg, tag] of batch) {
    let list = perKey.get(key);
    if (!list) { list = []; perKey.set(key, list); }
    list.push([msg, tag]);
  }
  for (const [key, lines] of perKey) {
    const box = logBoxes[key];
    if (!box) continue;
    const frag = document.createDocumentFragment();
    // 上限を超える分は、描画せずに捨てる（どうせ先頭から消えるため）
    for (const [msg, tag] of lines.slice(-MAX_LOG_LINES)) {
      const line = document.createElement("div");
      line.className = `log-line ${tag}`;
      line.textContent = msg;
      frag.appendChild(line);
    }
    box.appendChild(frag);
    for (let extra = box.childElementCount - MAX_LOG_LINES; extra > 0; extra--) box.firstElementChild?.remove();
    scrollLogToEnd(box);
  }
}

export function appendLog(key: string, msg: string, tag = "") {
  if (!logBoxes[key]) return;
  queued.push([key, msg, tag]);
  if (flushTimer === undefined) flushTimer = window.setTimeout(flushLogs, LOG_FLUSH_MS);
}

export function clearLog(key: string) {
  for (let i = queued.length - 1; i >= 0; i--) if (queued[i][0] === key) queued.splice(i, 1);
  const box = logBoxes[key];
  if (box) { box.innerHTML = ""; box.dataset.stick = "1"; }
}

// ── 共有ステータス / プログレスバー ───────────────────────
export function setStatus(msg: string) {
  const el = document.getElementById("progress-label");
  if (el) { el.textContent = msg; el.title = msg; }
}
export function setProgress(value: number, max?: number) {
  const fill = document.getElementById("progress-fill") as HTMLElement | null;
  if (!fill) return;
  if (max !== undefined) fill.dataset.max = String(max);
  const m = Number(fill.dataset.max || "1") || 1;
  fill.style.width = `${Math.max(0, Math.min(100, (value / m) * 100))}%`;
}
/** 実行中は「中止」を有効にし、実行系ボタン（data-needs-idle）を無効にする */
export function setCancelEnabled(running: boolean) {
  const btn = document.getElementById("btn-cancel") as HTMLButtonElement | null;
  if (btn) btn.disabled = !running;
  document.body.classList.toggle("is-busy", running);
  document.querySelectorAll<HTMLButtonElement>("[data-needs-idle]").forEach(b => { b.disabled = running; });
}

// ── トースト通知（操作を止めない通知） ─────────────────────
type ToastKind = "ok" | "warn" | "err";
let toastTimer: number | undefined;

export function notify(message: string, kind: ToastKind = "ok", durationSec = 4) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.innerHTML = "";
  el.className = `toast toast-${kind}`;
  const span = document.createElement("span");
  span.className = "toast-text";
  span.textContent = message;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "toast-close";
  btn.setAttribute("aria-label", "閉じる");
  btn.textContent = "×";
  btn.onclick = () => el.classList.add("hidden");
  el.append(span, btn);
  if (toastTimer) window.clearTimeout(toastTimer);
  const secs = Math.max(1, Math.min(30, Number.isFinite(durationSec) ? durationSec : 4));
  toastTimer = window.setTimeout(() => el.classList.add("hidden"), secs * 1000);
}

/** 設定の「通知」でON/OFFできる完了通知 */
export function showToast(message: string, enabled: boolean, durationSec: number) {
  if (!enabled) return;
  notify(message, "ok", durationSec);
}

// ── ダイアログ ────────────────────────────────────────────
// window.alert() は Electron(Windows) で閉じた後に入力欄がフォーカスを失い、
// 文字入力できなくなる既知の問題があるため、アプリ内ダイアログに置き換える。
export function showDialog(title: string, message: string, kind: "info" | "error" = "info"): Promise<void> {
  return new Promise(resolve => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    const box = document.createElement("div");
    box.className = `modal modal-${kind}`;
    box.setAttribute("role", kind === "error" ? "alertdialog" : "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "modal-title");

    const h = document.createElement("h2");
    h.id = "modal-title";
    h.textContent = title;
    const p = document.createElement("p");
    p.textContent = message;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn btn-primary";
    ok.textContent = "閉じる";
    actions.appendChild(ok);
    box.append(h, p, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    ok.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") { e.preventDefault(); ok.focus(); } // フォーカスをダイアログ内に留める
    };
    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      prevFocus?.focus?.();
      resolve();
    };
    ok.addEventListener("click", close);
    document.addEventListener("keydown", onKey, true);
  });
}

// 実行結果など「見落としたくないもの」だけをダイアログにし、入力不足などの軽い案内はトーストで出す
const DIALOG_TITLES = new Set(["完了", "出力完了"]);
export function alertInfo(title: string, msg: string) {
  if (DIALOG_TITLES.has(title)) void showDialog(title, msg, "info");
  else notify(msg.replace(/\n+/g, " "), "warn");
}
export function alertError(title: string, msg: string) { void showDialog(title, msg, "error"); }
