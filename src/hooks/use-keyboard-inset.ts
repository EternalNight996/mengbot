import { useEffect } from "react";

/**
 * 手机键盘避让。
 *
 * iOS Safari 弹键盘时只改 visual viewport，不改 layout viewport，输入框会被键盘盖住；
 * 这里把键盘遮挡高度写成 CSS 变量 --kb-inset，由 styles.css 收缩应用高度，
 * 输入区（在 flex 流里）就自然被顶上来，等于微信的手感。
 *
 * Android 弹键盘会直接 resize layout viewport，这里算出的 inset 接近 0，
 * 规则自然不生效，不会双重位移。
 *
 * 只挂一次（Shell 里），不要在组件树里重复调用。
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;

    const apply = () => {
      frame = 0;
      const inset = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      // 小于 80px 的变化通常是浏览器地址栏收缩，不是键盘，别去动布局。
      const open = inset >= 80;
      root.style.setProperty("--kb-inset", open ? `${inset}px` : "0px");
      if (open) root.setAttribute("data-kb-open", "");
      else root.removeAttribute("data-kb-open");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    /**
     * iOS 收键盘有时既不派发 visualViewport resize，也把 body 滚走半截不还原 —— 页面看得到、点不到。
     * 没有可编辑元素处于焦点时，把 inset 归零并钉回顶部；回到前台/从缓存恢复时同样重算。
     */
    const resetIfIdle = () => {
      const active = document.activeElement as HTMLElement | null;
      const editing = Boolean(active && active.matches("input, textarea, select, [contenteditable='true']"));
      if (editing) return;
      root.style.setProperty("--kb-inset", "0px");
      root.removeAttribute("data-kb-open");
      window.scrollTo(0, 0);
      schedule();
    };

    apply();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    document.addEventListener("focusout", () => window.setTimeout(resetIfIdle, 60));
    window.addEventListener("pageshow", resetIfIdle);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") resetIfIdle(); });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      root.style.removeProperty("--kb-inset");
      root.removeAttribute("data-kb-open");
    };
  }, []);
}
