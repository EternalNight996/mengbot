import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "mengbot-install-dismissed-at";
const WEEK = 7 * 24 * 60 * 60 * 1000;

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? "0");
    return Date.now() - at < WEEK;
  } catch {
    return false;
  }
}

// A direct install entry: Chrome/Edge fire beforeinstallprompt, so the button installs the app to the desktop (or the
// Android home screen) without the browser menu. iOS Safari has no prompt event, so it gets the share-sheet hint.
export function InstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(recentlyDismissed);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setHidden(true);
      return;
    }
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua);
    const safari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    setIosHint(ios && safari);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // While a field has focus the banner would sit on top of the form (and the keyboard), so it steps aside.
  // It is also click-through except for its own two controls: a full-width fixed card must never eat a tap
  // meant for the page underneath.
  const [fieldFocused, setFieldFocused] = useState(false);
  useEffect(() => {
    const onFocusChange = (event: FocusEvent) => {
      const node = event.target as HTMLElement | null;
      setFieldFocused(Boolean(node?.closest("input, textarea, select")));
    };
    document.addEventListener("focusin", onFocusChange);
    document.addEventListener("focusout", onFocusChange);
    return () => {
      document.removeEventListener("focusin", onFocusChange);
      document.removeEventListener("focusout", onFocusChange);
    };
  }, []);

  if (hidden || fieldFocused) return null;
  if (!promptEvent && !iosHint) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch { /* private mode */ }
  };

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") setHidden(true);
    else dismiss();
    setPromptEvent(null);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-[80] mx-auto flex w-[min(560px,calc(100%-24px))] items-center gap-3 rounded-2xl border border-white/10 bg-[#10161f]/95 px-4 py-3 text-white shadow-2xl backdrop-blur">
      <img src="/app-icon-192.png" alt="" className="h-10 w-10 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">安装 MengBot 到桌面</div>
        <div className="mt-0.5 text-xs leading-relaxed text-white/55">
          {iosHint ? "下载描述文件，命名 MengBot 即可" : "像 App 一样独立运行，不必每次开浏览器"}
        </div>
      </div>
      {promptEvent ? (
        <button
          type="button"
          onClick={() => void install()}
          className="pointer-events-auto shrink-0 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          安装
        </button>
      ) : (
        <a
          href="/download/MengBot.mobileconfig"
          className="pointer-events-auto shrink-0 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white/80 hover:text-white"
        >
          安装
        </a>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label="关闭"
        className="pointer-events-auto shrink-0 rounded-full px-2 py-2 text-xs text-white/45 hover:text-white/80"
      >
        关闭
      </button>
    </div>
  );
}
