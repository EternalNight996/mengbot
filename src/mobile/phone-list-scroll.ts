/**
 * 手机端列表的滚动位置。
 *
 * 原生 App 里返回列表会回到原来那一屏；Web 端因为列表是抽屉、进会话就卸载视觉，
 * 位置会丢。这里在进会话前记一次、回列表后放回去，让返回手感跟原生一致。
 */
const KEY = "mengbot.phone.listScroll";

/** 只接受有限的非负数；脏值一律回到顶部。 */
export function clampScrollTop(raw: string | null): number {
  if (raw === null || raw === "") return 0;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function findScroller(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const root = document.querySelector<HTMLElement>("[data-sidebar-root]");
  if (!root) return null;
  const candidates = [root, ...root.querySelectorAll<HTMLElement>("*")];
  for (const el of candidates) {
    if (el.scrollHeight - el.clientHeight > 8) return el;
  }
  return root;
}

export function rememberListScroll(): void {
  const el = findScroller();
  if (!el || typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(KEY, String(el.scrollTop));
  } catch {
    /* 隐私模式写不进去就算了，不影响功能 */
  }
}

export function restoreListScroll(): void {
  if (typeof sessionStorage === "undefined") return;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
  } catch {
    return;
  }
  const top = clampScrollTop(raw);
  if (top === 0) return;
  const el = findScroller();
  if (!el) return;
  el.scrollTop = top;
}

export function forgetListScroll(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* 同上 */
  }
}
