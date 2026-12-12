import { useEffect } from "react";

/**
 * 深链定位：`?chat=x&mention=y` 进来后，等那条消息渲染出来、滚过去、闪一下，然后把参数摘掉。
 * 消息是异步加载的，所以轮询一段（最多约 2.4 秒），放弃时也不报错。
 */
export function useMentionLink(
  enabled: boolean,
  chatId: string | null,
  mentionId: string | null,
  onConsumed: () => void,
) {
  useEffect(() => {
    if (!enabled || !chatId || !mentionId) return;
    let cancelled = false;
    let tries = 0;
    let flashTimer = 0;

    const tick = () => {
      if (cancelled) return;
      const row = document.querySelector<HTMLElement>(`[data-message-id="${mentionId.replace(/"/g, '\\"')}"]`);
      if (row) {
        row.scrollIntoView({ block: "center", behavior: "smooth" });
        row.setAttribute("data-mention-flash", "");
        flashTimer = window.setTimeout(() => row.removeAttribute("data-mention-flash"), 1600);
        onConsumed();
        return;
      }
      tries += 1;
      if (tries < 20) window.setTimeout(tick, 120);
    };
    tick();
    return () => {
      cancelled = true;
      window.clearTimeout(flashTimer);
    };
  }, [enabled, chatId, mentionId, onConsumed]);
}
