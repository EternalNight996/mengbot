// @vitest-environment happy-dom
// The running call bar shows a local privacy indicator: only "on" means the camera is being captured and sent.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  handlers: null as null | { onReady(info: { provider: string; inputRate: number; outputRate: number; video?: boolean }): void; onCamera?(state: string, detail?: string): void; onVideo?(event: { source: "camera" | "desktop" | null; state: "off" | "preparing" | "on" | "error"; detail?: string }): void; onEnded(reason: string): void },
  open: vi.fn(),
}));
vi.mock("@/lib/live-domestic-call", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/live-domestic-call")>(), openDomesticAudio: fakes.open }));

import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import { configureLiveMedia, resetLiveMedia, setLiveCameraEnabled, startLiveCall } from "@/lib/live-call-media";
import { LiveCallBar } from "./LiveCallBar";

const bot: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [],
};
const value = { state: { ...initialState, config: { live: { configured: true, provider: "mengbot", voice: "zh_female_xiaohe_jupiter_bigtts", readTypedReplies: true, idleMinutes: 5 } } } as AppState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
const markup = () => renderToStaticMarkup(createElement(BotEditorStore, { value, children: createElement(LiveCallBar, { bot }) }));
const audio = { mute: vi.fn(), interrupt: vi.fn(), hangUp: vi.fn(), continueWaiting: vi.fn(), cancelTask: vi.fn(), setCameraEnabled: vi.fn() };

beforeEach(() => {
  vi.stubGlobal("window", { ogb: { speechStop: vi.fn(async () => {}), jarvis: { captureDesktopFrame: vi.fn(async () => ({ ok: false, code: "unavailable" })) } } });
  fakes.handlers = null;
  for (const method of Object.values(audio)) method.mockClear();
  fakes.open.mockReset();
  fakes.open.mockImplementation(async (_target: unknown, handlers: typeof fakes.handlers) => { fakes.handlers = handlers; return audio; });
  resetLiveMedia();
  configureLiveMedia({ request: vi.fn(async () => ({})) as never });
});
afterEach(() => { resetLiveMedia(); vi.unstubAllGlobals(); });

describe("LiveCallBar local camera indicator", () => {
  it("shows manual camera and desktop switches, both off by default, on a pure-voice aggregate call", async () => {
    await startLiveCall({ botId: bot.id, threadId: bot.threadId }, { domestic: "mengbot" });
    fakes.handlers!.onReady({ provider: "MengBot 聚合 · Seeduplex", inputRate: 16_000, outputRate: 24_000 });
    let html = markup();
    expect(html).toContain("data-call-bar");
    expect(html).toContain('data-call-camera="off"');
    expect(html).toContain('data-call-desktop="off"');
    expect(html).toContain('data-call-video-state="off"');
    expect(html).toMatch(/data-call-camera-label[^>]*>摄像头<\/span>/);
    expect(html).toMatch(/data-call-desktop-label[^>]*>桌面<\/span>/);
    expect(html).not.toContain('data-call-camera-label="">摄像头开');
    expect(html).not.toContain('data-call-desktop-label="">桌面开');
    // Pure voice never asked for a camera/desktop source during start; switches are manual only.
    expect(audio.setCameraEnabled).not.toHaveBeenCalled();
    fakes.handlers!.onVideo?.({ source: "desktop", state: "preparing" });
    html = markup();
    expect(html).toContain('data-call-desktop="on"');
    expect(html).toContain('data-call-desktop-state="preparing"');
    // The visible caption never changes; only the icon state does.
    expect(html).toMatch(/data-call-desktop-label[^>]*>桌面<\/span>/);
    expect(html).toContain('data-call-camera="off"');
    fakes.handlers!.onVideo?.({ source: "desktop", state: "on" });
    html = markup();
    expect(html).toContain('data-call-desktop="on"');
    expect(html).toContain('data-call-desktop-state="on"');
    expect(html).toMatch(/data-call-desktop-label[^>]*>桌面<\/span>/);
    expect(html).toContain("≤2 FPS");
    expect(html).toContain('data-call-camera="off"');
    fakes.handlers!.onVideo?.({ source: "desktop", state: "error", detail: "屏幕录制权限被拒绝或未授权。" });
    html = markup();
    expect(html).toContain('data-call-desktop-state="error"');
    expect(html).toMatch(/data-call-desktop-label[^>]*>桌面<\/span>/);
    expect(html).toContain("屏幕录制权限被拒绝或未授权。");
    expect(html).toContain('data-call-desktop="off"');
  });

  it("switches from off/preparing to on only when the camera really captures, and back to off with the notice", async () => {
    await startLiveCall({ botId: bot.id, threadId: bot.threadId }, { domestic: "mengbot" });
    fakes.handlers!.onReady({ provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    fakes.handlers!.onCamera?.("starting");
    let html = markup();
    expect(html).toContain('data-call-camera="on"');
    expect(html).toContain('data-call-camera-state="starting"');
    expect(html).toContain('data-call-video-state="preparing"');
    expect(html).toMatch(/data-call-camera-label[^>]*>摄像头<\/span>/);
    expect(html).not.toContain('data-call-camera-label="">摄像头开');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="取消准备摄像头"');
    expect(html).toContain("正在切换到 SeedRealtime 视频通话并准备画面");

    fakes.handlers!.onCamera?.("on");
    html = markup();
    expect(html).toContain('data-call-camera="on"');
    expect(html).toContain('data-call-camera-state="on"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="关闭摄像头"');
    expect(html).toContain('data-call-camera-state="on"');
    expect(html).toMatch(/data-call-camera-label[^>]*>摄像头<\/span>/);
    expect(html).toContain("正在向视觉模型发送真实画面");

    fakes.handlers!.onCamera?.("denied", "摄像头权限被拒绝，已降级为纯语音。");
    html = markup();
    expect(html).toContain('data-call-camera="off"');
    expect(html).toContain('data-call-camera-state="denied"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="打开摄像头"');
    expect(html).toMatch(/data-call-camera-label[^>]*>摄像头<\/span>/);
    expect(html).not.toMatch(/data-call-camera-label[^>]*>摄像头异常<\/span>/);
    expect(html).toContain('data-call-video-state="error"');
    expect(html).toContain("摄像头权限被拒绝，已降级为纯语音。");
    // The audio call bar and its hang-up control remain available: denial is not a dropped call.
    expect(html).toContain('aria-label="Hang up"');
    expect(html).not.toContain('data-call-ended');
  });

  it("the camera button delegates to the active domestic audio session and never hangs up", async () => {
    await startLiveCall({ botId: bot.id, threadId: bot.threadId }, { domestic: "mengbot" });
    fakes.handlers!.onReady({ provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    fakes.handlers!.onCamera?.("on");
    setLiveCameraEnabled(false);
    expect(audio.setCameraEnabled).toHaveBeenLastCalledWith(false);
    expect(audio.hangUp).not.toHaveBeenCalled();
    setLiveCameraEnabled(true);
    expect(audio.setCameraEnabled).toHaveBeenLastCalledWith(true);
  });
});
