import { useCallback, useEffect, useRef, useState } from "react";
import { phoneChatSearch, phoneListSearch, phoneMentionConsumedSearch, readPhoneChat, readPhoneMention } from "./mobile-route";

/**
 * 只在手机宽度生效：把"当前在哪一页"交给浏览器历史。
 * 桌面端 enabled=false，所有方法直接返回，行为与改动前完全一致。
 */
export function usePhoneRoute(enabled: boolean) {
  const [chatId, setChatId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readPhoneChat(window.location.search),
  );
  const [mentionId, setMentionId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readPhoneMention(window.location.search),
  );
  /** In-app chat entries this page pushed. A deep link (`?chat=x` typed in) pushed none, so there is nothing to pop. */
  const pushed = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      // A popstate means the browser took an entry back; what is left is bookkeeping we no longer control.
      pushed.current = 0;
      setChatId(readPhoneChat(window.location.search));
      setMentionId(readPhoneMention(window.location.search));
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const open = useCallback(
    (id: string) => {
      if (!enabled || typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.search = phoneChatSearch(url.search, id);
      window.history.pushState({ phoneChat: id }, "", url);
      pushed.current += 1;
      setChatId(id);
    },
    [enabled],
  );

  /** Back out of a chat. With an entry of our own to pop, let the browser move; from a deep link there is none, so
   * strip the parameter in place — otherwise the button would leave the app (or do nothing at all). */
  /** Answers whether it actually left a chat; the caller opens the list when it did not (a chat can be on screen
   * without a "?chat=" entry, for instance after a slow first paint, and the button must still work). */
  const back = useCallback(() => {
    if (!enabled || typeof window === "undefined") return false;
    if (readPhoneChat(window.location.search) === null) return false;
    if (pushed.current > 0) {
      pushed.current -= 1;
      window.history.back();
      return true;
    }
    const url = new URL(window.location.href);
    // The mention points into the chat we are leaving, so it goes with it.
    url.search = phoneMentionConsumedSearch(phoneListSearch(url.search));
    window.history.replaceState(window.history.state, "", url);
    setChatId(null);
    setMentionId(null);
    return true;
  }, [enabled]);

  /** 定位消费掉之后把 `mention` 从地址里摘掉，避免返回时重放。 */
  const consumeMention = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.delete("mention");
    window.history.replaceState(window.history.state, "", url);
    setMentionId(null);
  }, []);

  return { chatId, mentionId, open, back, consumeMention };
}
