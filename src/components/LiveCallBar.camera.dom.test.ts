// @vitest-environment happy-dom
// The running call bar shows a local privacy indicator: only "on" means the camera is being captured and sent.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  handlers: null as null | { onReady(info: { provider: string; inputRate: number; outputRate: number; video?: boolean }): void; onCamera?(state: string, detail?: string): void; onEnded(reason: string): void },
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
  vi.stubGlobal("window", { ogb: { speechStop: vi.fn(async () => {}) } });
  fakes.handlers = null;
  for (const method of Object.values(audio)) method.mockClear();
  fakes.open.mockReset();
  fakes.open.mockImplementation(async (_target: unknown, handlers: typeof fakes.handlers) => { fakes.handlers = handlers; return audio; });
  resetLiveMedia();
  configureLiveMedia({ request: vi.fn(async () => ({})) as never });
});
afterEach(() => { resetLiveMedia(); vi.unstubAllGlobals(); });

describe("LiveCallBar local camera indicator", () => {
  it("shows no camera control on a pure-voice call", async () => {
    await startLiveCall({ botId: bot.id, threadId: bot.threadId }, { domestic: "mengbot" });
    fakes.handlers!.onReady({ provider: "MengBot 聚合 · Seeduplex", inputRate: 16_000, outputRate: 24_000 });
    const html = markup();
    expect(html).toContain("data-call-bar");
    expect(html).not.toContain("data-call-camera");
    expect(html).not.toContain("摄像头");
  });

  it("switches from off/preparing to on only when the camera really captures, and back to off with the notice", async () => {
    await startLiveCall({ botId: bot.id, threadId: bot.threadId }, { domestic: "mengbot" });
    fakes.handlers!.onReady({ provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    fakes.handlers!.onCamera?.("starting");
    let html = markup();
    expect(html).toContain('data-call-camera="off"');
    expect(html).toContain('data-call-camera-state="starting"');
    expect(html).toContain("摄像头准备中");
    expect(html).not.toContain("data-call-camera-label=\"\">摄像头开");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="摄像头准备中"');

    fakes.handlers!.onCamera?.("on");
    html = markup();
    expect(html).toContain('data-call-camera="on"');
    expect(html).toContain('data-call-camera-state="on"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="关闭摄像头"');
    expect(html).toContain("摄像头开");
    expect(html).toContain("画面仅用于本次通话");

    fakes.handlers!.onCamera?.("denied", "摄像头权限被拒绝，已降级为纯语音。");
    html = markup();
    expect(html).toContain('data-call-camera="off"');
    expect(html).toContain('data-call-camera-state="denied"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="打开摄像头"');
    expect(html).toContain("摄像头关");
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
