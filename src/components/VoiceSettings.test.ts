// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  dispatch: vi.fn(),
  platform: "darwin",
  config: { tts: { configured: true, provider: "elevenlabs", voice: "" } } as Record<string, unknown>,
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { config: fixture.config }, dispatch: fixture.dispatch }),
}));
vi.mock("@/components/DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { host: { platform: fixture.platform }, dictation: { available: false }, localComputer: { available: false } } }),
}));

const { VoiceSettings } = await import("./VoiceSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIBRARY = { id: "lib-1", label: "Library Rachel", description: "irish", publicOwnerId: "owner2" };
const bot = (id: string): Bot => ({
  id, threadId: "t", name: id, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "codex", model: "m" },
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fixture.platform = "darwin";
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  fixture.api.mockReset();
  fixture.dispatch.mockReset();
});

function addLater() {
  let resolve!: (value: { voiceId: string }) => void;
  const added = new Promise<{ voiceId: string }>((done) => (resolve = done));
  fixture.api.mockImplementation((path: string) =>
    path === "/api/tts/voices/add" ? added : Promise.resolve({ voices: [LIBRARY] }));
  return resolve;
}

const render = (forBot: Bot, onPatch: (patch: Record<string, unknown>) => void) =>
  act(async () => root.render(createElement(VoiceSettings, { bot: forBot, onPatch })));
const trigger = () => host.querySelector<HTMLButtonElement>("[data-voice-picker]")!;

async function pickLibraryVoice() {
  await act(async () => trigger().click());
  const row = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.includes("Library Rachel"))!;
  await act(async () => row.click());
}

describe("VoiceSettings", () => {
  it("sets a library voice once ElevenLabs has added it, and says it is adding meanwhile", async () => {
    const resolve = addLater();
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    await pickLibraryVoice();

    expect(fixture.api).toHaveBeenCalledWith("/api/tts/voices/add", expect.objectContaining({ method: "POST" }));
    expect(trigger().textContent).toContain("Adding…");
    await act(async () => resolve({ voiceId: "added-1" }));
    expect(onPatch).toHaveBeenCalledWith({ voice: "added-1" });
    expect(trigger().disabled).toBe(false);
  });

  it("drops an add that settles after the bot changed, so it never lands on the wrong bot", async () => {
    const resolve = addLater();
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    await pickLibraryVoice();

    await render(bot("salt"), onPatch);
    expect(trigger().textContent).not.toContain("Adding…");
    await act(async () => resolve({ voiceId: "added-1" }));
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("lays the voice services out in two rows", async () => {
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    const radios = [...host.querySelectorAll<HTMLElement>('[role="radiogroup"] [role="radio"]')];
    expect(radios.map((radio) => radio.textContent)).toEqual([
      "ElevenLabs", "Fish Audio", "Grok (xAI)", "Gemini", "Built-in system voices", "MOSS", "DeepSeek", "Chatterbox (local)",
    ]);
    expect(radios.map((radio) => radio.className.match(/col-span-\d/)?.[0])).toEqual([
      "col-span-2", "col-span-2", "col-span-2", "col-span-2", "col-span-2", "col-span-2", "col-span-2", "col-span-2",
    ]);
  });
});

describe("VoiceSettings effective speech routing", () => {
  const MB_TTS = {
    configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合",
    model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv",
    voices: [{ id: "female-shaonv", label: "少女音" }, { id: "male-qn-qingse", label: "青涩青年" }], price: "¥0.10/千字",
  };

  it("shows the MengBot aggregate route, default voice and folds self-hosted engines when MengBot is active", async () => {
    fixture.config = { tts: MB_TTS };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    const banner = host.querySelector('[data-voice-route="mb"]')!;
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain("Current read-aloud: MengBot 聚合 · minimax-speech-2.8-hd · voice 少女音 (female-shaonv)");
    expect(banner.textContent).toContain("no separate speech API key to enter");
    const details = host.querySelector<HTMLDetailsElement>("details[data-voice-self-hosted]")!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(host.textContent).not.toContain("ElevenLabs key is shared");
    const select = host.querySelector<HTMLSelectElement>("select")!;
    expect(select).not.toBeNull();
    expect(select.value).toBe("female-shaonv");
    expect([...select.options].map((option) => option.textContent)).toEqual(expect.arrayContaining(["少女音", "青涩青年"]));
  });

  it("saves the picked MengBot voice through the existing bot patch", async () => {
    fixture.config = { tts: MB_TTS };
    fixture.api.mockResolvedValue({ voices: [] });
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    const select = host.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "male-qn-qingse");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onPatch).toHaveBeenCalledWith({ voice: "male-qn-qingse" });
  });

  it("keeps the self-configured engine UI when the route is own, and names its platform and model", async () => {
    fixture.config = { tts: { configured: true, ready: true, provider: "fish", voice: "fish-v", model: "s2.1-pro", source: "own", platformLabel: "Fish Audio", modelLabel: "Fish Audio" } };
    fixture.api.mockResolvedValue({ voices: [LIBRARY] });
    await render(bot("pepper"), vi.fn());
    const route = host.querySelector('[data-voice-route="own"]')!;
    expect(route.textContent).toContain("Current speech platform: Fish Audio · s2.1-pro");
    expect(host.querySelector('[data-voice-route="mb"]')).toBeNull();
    expect(host.querySelector("details[data-voice-self-hosted]")).toBeNull();
    expect(host.querySelector('[role="radiogroup"]')?.textContent).toContain("Fish Audio");
  });

  it("shows the configured platform, model and reason when no speech route is ready", async () => {
    fixture.config = { tts: { configured: false, ready: false, provider: "moss", voice: "", model: "moss-tts", source: "none", platformLabel: "MOSS", reason: "还没有配置语音合成" } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    const route = host.querySelector('[data-voice-route="none"]')!;
    expect(route.textContent).toContain("Current speech platform: MOSS · moss-tts");
    expect(route.textContent).toContain("还没有配置语音合成");
    expect(host.querySelector('[data-voice-route="mb"]')).toBeNull();
  });
  it("switches from MengBot to a self-configured engine by pinning only ai.caps.tts, preserving ASR and dropping a legacy voice key", async () => {
    // An old response may still carry the retired voice key beside explicit ASR; saving must neither resend it nor touch ASR.
    fixture.config = { tts: MB_TTS, ai: { caps: { chat: { mode: "auto" }, voice: { mode: "fixed", modelId: "own:elevenlabs" }, asr: { mode: "fixed", modelId: "own:moss-transcribe-1.0" } }, revision: 7 } };
    const ownConfig = {
      tts: { configured: true, ready: true, provider: "fish", voice: "fish-v", model: "fish-audio", source: "own", platformLabel: "Fish Audio", modelLabel: "fish-audio" },
      ai: { caps: { chat: { mode: "auto" }, tts: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "fixed", modelId: "own:moss-transcribe-1.0" } }, revision: 8 },
    };
    fixture.api.mockImplementation((path: string, init?: { method?: string }) => path === "/api/config" && init?.method === "PUT" ? Promise.resolve(ownConfig) : Promise.resolve({ voices: [] }));
    await render(bot("pepper"), vi.fn());
    const fish = [...host.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')].find((button) => button.textContent === "Fish Audio")!;
    await act(async () => { fish.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const request = fixture.api.mock.calls.find((call) => call[0] === "/api/config" && (call[1] as { method?: string } | undefined)?.method === "PUT")!;
    const body = JSON.parse(String((request[1] as { body?: string }).body));
    expect(body.tts).toEqual({ provider: "fish" });
    expect(body.ai.caps.tts).toMatchObject({ mode: "fixed", modelId: "own:fish-audio" });
    expect(body.ai.caps.voice).toBeUndefined();
    expect(body.ai.caps.asr).toEqual({ mode: "fixed", modelId: "own:moss-transcribe-1.0" });
    expect(body.ai.caps.chat).toEqual({ mode: "auto" });
    expect(body.ai.revision).toBe(7);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: ownConfig });
    fixture.config = ownConfig;
    await render(bot("pepper"), vi.fn());
    expect(host.querySelector('[data-voice-route="own"]')?.textContent).toContain("Current speech platform: Fish Audio · fish-audio");
    expect(host.querySelector('[data-voice-route="mb"]')).toBeNull();
  });

  it("lets Windows hosts pick built-in system voices through tts.provider only, never a fixed own:system-voice pin", async () => {
    fixture.platform = "win32";
    fixture.config = { tts: MB_TTS, ai: { caps: { asr: { mode: "fixed", modelId: "own:moss-transcribe-1.0" } }, revision: 3 } };
    const systemConfig = { tts: { configured: true, ready: true, provider: "system", voice: "", model: "system-voice", source: "local", platformLabel: "本机语音", modelLabel: "system-voice" }, ai: { caps: { tts: { mode: "auto" }, asr: { mode: "fixed", modelId: "own:moss-transcribe-1.0" } }, revision: 4 } };
    fixture.api.mockImplementation((path: string, init?: { method?: string }) => path === "/api/config" && init?.method === "PUT" ? Promise.resolve(systemConfig) : Promise.resolve({ voices: [] }));
    await render(bot("pepper"), vi.fn());
    const system = [...host.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')].find((button) => button.textContent === "Built-in system voices")!;
    expect(system).not.toBeUndefined();
    expect(system.disabled).toBe(false);
    await act(async () => { system.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const request = fixture.api.mock.calls.find((call) => call[0] === "/api/config" && (call[1] as { method?: string } | undefined)?.method === "PUT")!;
    const body = JSON.parse(String((request[1] as { body?: string }).body));
    expect(body.tts).toEqual({ provider: "system" });
    expect(body.ai.caps.tts).toEqual({ mode: "auto" });
    expect(body.ai.caps.voice).toBeUndefined();
    expect(body.ai.caps.asr).toEqual({ mode: "fixed", modelId: "own:moss-transcribe-1.0" });
    expect(JSON.stringify(body)).not.toContain("own:system-voice");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: systemConfig });
  });

  it("shows the bot's own whitelisted voice, and falls back to the real default when it is not offered", async () => {
    fixture.config = { tts: MB_TTS };
    fixture.api.mockResolvedValue({ voices: [] });
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "male-qn-qingse" }, onPatch);
    const banner = host.querySelector('[data-voice-route="mb"]')!;
    expect(banner.textContent).toContain("Current read-aloud: MengBot 聚合 · minimax-speech-2.8-hd · voice 青涩青年 (male-qn-qingse)");
    expect(banner.getAttribute("data-voice-effective-id")).toBe("male-qn-qingse");
    expect(banner.getAttribute("data-voice-fallback")).toBe("false");
    expect(host.querySelector<HTMLSelectElement>("select")!.value).toBe("male-qn-qingse");
    expect(onPatch).not.toHaveBeenCalled();

    await render({ ...bot("pepper"), voice: "old-elevenlabs-voice" }, onPatch);
    const fallback = host.querySelector('[data-voice-route="mb"]')!;
    expect(fallback.textContent).toContain("voice 少女音 (female-shaonv)");
    expect(fallback.textContent).not.toContain("old-elevenlabs-voice");
    expect(fallback.getAttribute("data-voice-effective-id")).toBe("female-shaonv");
    expect(fallback.getAttribute("data-voice-fallback")).toBe("true");
    expect(fallback.querySelector("[data-voice-fallback-note]")?.textContent).toContain("isn't offered by MengBot");
    expect(fallback.querySelector("[data-voice-fallback-note]")?.textContent).toContain("少女音 (female-shaonv)");
    expect(host.querySelector<HTMLSelectElement>("select")!.value).toBe("female-shaonv");
    expect(onPatch).not.toHaveBeenCalled();
  });
});
