// ── タブ切替（Notebook 相当） ────────────────────────────────
export function initTabbar(barId: string) {
  const bar = document.getElementById(barId);
  if (!bar) return;
  bar.querySelectorAll<HTMLButtonElement>(".tab").forEach(btn => {
    btn.addEventListener("click", () => selectTab(barId, btn.dataset.tab!));
  });
}

export function selectTab(barId: string, panelId: string) {
  const bar = document.getElementById(barId)!;
  bar.querySelectorAll<HTMLButtonElement>(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === panelId));
  const panels = Array.from(bar.querySelectorAll<HTMLButtonElement>(".tab")).map(b => b.dataset.tab!);
  for (const pid of panels) {
    const el = document.getElementById(pid);
    if (el) el.classList.toggle("active", pid === panelId);
  }
}

// ── ログボックス ──────────────────────────────────────────
const logBoxes: Record<string, HTMLElement> = {};
export function registerLogBox(key: string, el: HTMLElement) { logBoxes[key] = el; }

export function appendLog(key: string, msg: string, tag = "") {
  const box = logBoxes[key];
  if (!box) return;
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
  const line = document.createElement("div");
  line.className = `log-line ${tag}`;
  line.textContent = msg;
  box.appendChild(line);
  if (atBottom) box.scrollTop = box.scrollHeight;
}

export function clearLog(key: string) {
  const box = logBoxes[key];
  if (box) box.innerHTML = "";
}

// ── 共有ステータス / プログレスバー ───────────────────────
export function setStatus(msg: string) {
  const el = document.getElementById("progress-label");
  if (el) el.textContent = msg;
}
export function setProgress(value: number, max?: number) {
  const fill = document.getElementById("progress-fill") as HTMLElement | null;
  if (!fill) return;
  if (max !== undefined) fill.dataset.max = String(max);
  const m = Number(fill.dataset.max || "1") || 1;
  fill.style.width = `${Math.min(100, (value / m) * 100)}%`;
}
export function setCancelEnabled(enabled: boolean) {
  const btn = document.getElementById("btn-cancel") as HTMLButtonElement | null;
  if (btn) btn.disabled = !enabled;
}

// ── トースト通知 ──────────────────────────────────────────
let toastTimer: number | undefined;
export function showToast(message: string, enabled: boolean, durationSec: number) {
  if (!enabled) return;
  const el = document.getElementById("toast")!;
  el.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = "✅ " + message;
  span.style.flex = "1";
  const btn = document.createElement("button");
  btn.textContent = "×";
  btn.onclick = () => el.classList.add("hidden");
  el.appendChild(span);
  el.appendChild(btn);
  el.classList.remove("hidden");
  if (toastTimer) window.clearTimeout(toastTimer);
  const secs = Math.max(1, Math.min(30, durationSec));
  toastTimer = window.setTimeout(() => el.classList.add("hidden"), secs * 1000);
}

export function alertInfo(title: string, msg: string) { window.alert(`${title}\n\n${msg}`); }
export function alertError(title: string, msg: string) { window.alert(`❌ ${title}\n\n${msg}`); }
