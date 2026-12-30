// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endCall } from "@/lib/call";
import { configureLiveMedia, hangUpLiveCall, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";
import { BotEditorStore, initialState, StoreProvider, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import { LiveCallBar } from "./LiveCallBar";
import { CALL_ROLE_PRESETS, DEFAULT_CALL_GREETING, LiveRoleDialog } from "./LiveRoleDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot: Bot = {
  id: "atlas",
  threadId: "thread-atlas",
  name: "Atlas",
  title: "",
  description: "",
  notifications: true,
  color: "green",
  unread: false,
  modelSelection: { instanceId: "claude", model: "opus-internal-7" },
  messages: [],
};
const chatModel = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available" },
  models: { default: "sonnet-internal-4-5", options: [{ id: "opus-internal-7", label: "Opus 4.1", vendor: "Anthropic" }] },
} as InstanceInfo;
const call = { callId: "c1", botId: bot.id, threadId: bot.threadId, client: "desktop", voice: "marin", startedAt: 5, status: "connecting" } as const;
const onServerPage = () => ({ dictation: { available: false, engine: "none", onDevice: false, reasonCode: "remote-server" } }) as DesktopCapabilities;
const blocked = async (): Promise<MediaStream> => { throw new DOMException("denied", "NotAllowedError"); };
const track = { enabled: true, stop: () => {} };
const microphone = async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) as unknown as MediaStream;
const peer = () => ({
  ontrack: null,
  localDescription: { sdp: "v=0\r\n" },
  iceGatheringState: "complete",
  connectionState: "new",
  addTrack: () => {},
  createDataChannel: () => ({ readyState: "connecting", close: () => {} }),
  createOffer: async () => ({ type: "offer", sdp: "v=0\r\n" }),
  setLocalDescription: async () => {},
  setRemoteDescription: async () => {},
  close: () => {},
}) as unknown as RTCPeerConnection;

let host: HTMLDivElement;
let root: Root;
const render = () => flushSync(() => root.render(createElement(StoreProvider, null, createElement(LiveCallBar, { bot }))));
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetLiveMedia();
  endCall();
  vi.unstubAllGlobals();
});

describe("LiveCallBar's notice button", () => {
  it("Open in browser opens this page in the web browser", async () => {
    const openInBrowser = vi.fn();
    const request = vi.fn();
    configureLiveMedia({ getUserMedia: blocked, capabilities: onServerPage, pageMicrophone: async () => "refused", openInBrowser, request: request as never });
    await startLiveCall({ botId: bot.id, threadId: bot.threadId });
    render();
    const open = button("Open in browser");
    expect(open).not.toBeNull();
    open!.click();
    expect(openInBrowser).toHaveBeenCalledExactlyOnceWith(location.href);
    expect(request).not.toHaveBeenCalled();
  });

  it("Try again starts the call again", async () => {
    let allowed = false;
    const request = vi.fn(async (path: string) => {
      if (path === "/api/live/session") return { call, transport: { type: "webrtc", sdp: "answer" } };
      throw new Error(`unexpected ${path}`);
    });
    const openInBrowser = vi.fn();
    configureLiveMedia({
      getUserMedia: () => (allowed ? microphone() : blocked()),
      createPeer: peer,
      request: request as never,
      iceTimeoutMs: 50,
      capabilities: onServerPage,
      pageMicrophone: async () => "allowed",
      openInBrowser,
    });
    await startLiveCall({ botId: bot.id, threadId: bot.threadId });
    render();
    const retry = button("Try again");
    expect(retry).not.toBeNull();
    allowed = true;
    retry!.click();
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith("/api/live/session", expect.objectContaining({ method: "POST" })));
    expect(openInBrowser).not.toHaveBeenCalled();
  });
});

const liveSettings = (roles?: Record<string, unknown>) => ({
  configured: true,
  provider: "mengbot",
  voice: "",
  readTypedReplies: true,
  idleMinutes: 5,
  ...(roles ? { roles } : {}),
});
const storeWithLive = (live: unknown, dispatch = vi.fn(), extra: Partial<AppState> = {}, config: Record<string, unknown> = {}) => ({
  state: { ...initialState, bots: [bot], ...extra, config: { live, ...config } as AppState["config"] },
  dispatch,
  flushBotPatches: async () => null,
  refreshInstances: async () => {},
  refreshModels: async () => {},
});
const beginPendingCall = () => {
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
  void startLiveCall({ botId: bot.id, threadId: bot.threadId });
};
const gear = () => host.querySelector<HTMLButtonElement>("[data-call-role-gear]")!;
const roleDialog = () => document.querySelector<HTMLElement>("[data-call-role-dialog]");
const renderRoleBar = async (value: ReturnType<typeof storeWithLive>) => {
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(LiveCallBar, { bot }) }));
  });
};
const openRoleDialog = async () => {
  await act(async () => { gear().click(); });
  const dialog = roleDialog();
  expect(dialog).not.toBeNull();
  return dialog!;
};

describe("LiveCallBar's call character gear", () => {
  it("opens the four-section call settings dialog for this bot instead of the old call settings popover", async () => {
    const storedVoice = domesticLiveProvider("mengbot")!.voices[1]!.id;
    beginPendingCall();
    await renderRoleBar(storeWithLive(liveSettings({
      atlas: { name: "小梦", type: "advisor", prompt: "你是顾问", voice: storedVoice, greeting: "你好，我是{name}", greetingEnabled: true },
    }), vi.fn(), { instances: [chatModel] }));
    // The gear is still in the call bar and now names the dialog it opens.
    expect(gear().getAttribute("aria-label")).toBe("Call character");
    expect(gear().getAttribute("title")).toBe("Call character");
    expect(gear().getAttribute("aria-expanded")).toBe("false");
    expect(gear().getAttribute("aria-haspopup")).toBe("dialog");
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    const dialog = await openRoleDialog();
    // The dialog portals to the body, so it is not nested in the bar or in the old absolute popover wrapper.
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    const panel = dialog.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(panel.getAttribute("aria-label")).toBe("Call settings");
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(panel.querySelector("h2")?.textContent).toBe("Call settings");
    expect(panel.getAttribute("data-call-role-apply-timing")).toBe("nextCall");
    // Four sections in one left-hand tab list; Basics opens first.
    expect([...dialog.querySelectorAll("[data-call-role-tab]")].map((tab) => tab.getAttribute("data-call-role-tab"))).toEqual(["basic", "role", "voice", "read"]);
    expect(dialog.querySelector('[data-call-role-panel="basic"]')).not.toBeNull();
    expect(dialog.querySelector("[data-live-sound-card]")).not.toBeNull();
    expect(dialog.querySelector("[data-live-memory-card]")).not.toBeNull();
    expect(dialog.querySelector("[data-live-permissions-card]")).not.toBeNull();

    // Character lives on its own tab: the active line falls back to MOSS for a mengbot provider without activeVoice.
    await act(async () => { dialog.querySelector<HTMLButtonElement>('[data-call-role-tab="role"]')!.click(); });
    expect(dialog.querySelector('[data-call-role-panel="role"]')).not.toBeNull();
    expect(dialog.querySelector<HTMLInputElement>("[data-call-role-name]")?.value).toBe("小梦");
    expect(dialog.querySelector<HTMLTextAreaElement>("[data-call-role-prompt]")?.value).toBe("你是顾问");
    expect(dialog.querySelector('[data-call-role-preset="advisor"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(dialog.querySelector("[data-call-role-preview-greeting]")?.textContent).toBe("你好，我是小梦");
    expect(dialog.querySelector('[data-live-track="moss"]')?.getAttribute("aria-pressed")).toBe("true");

    // Voices live on the Voice tab; the stored MOSS voice is selected for the MOSS track.
    await act(async () => { dialog.querySelector<HTMLButtonElement>('[data-call-role-tab="voice"]')!.click(); });
    expect(dialog.querySelector('[data-call-role-panel="voice"]')).not.toBeNull();
    expect(dialog.querySelector('[data-live-voice-track="moss"]')?.getAttribute("aria-checked")).toBe("true");
    expect(dialog.querySelector(`[data-call-role-voice="${storedVoice}"]`)?.getAttribute("aria-checked")).toBe("true");
    // The header pill shows the real call voice model, not the bot's Opus chat model.
    const modelPill = dialog.querySelector<HTMLElement>("[data-call-role-model]");
    expect(modelPill?.textContent).toBe("Voice model · moss-vl-realtime-1.0");
    expect(modelPill?.getAttribute("title")).toBe("moss-vl-realtime-1.0");
    expect(dialog.textContent).not.toContain("Opus 4.1");
    // Opened mid-call, the footer says saved changes apply from the next call and the running call is unaffected.
    expect(dialog.textContent).toContain("Saved changes apply from your next call; the call in progress is not affected. Audio changes take effect right away.");
    expect(dialog.textContent).not.toContain("A new voice applies from the next sentence");
    expect(gear().getAttribute("aria-expanded")).toBe("true");
    // Nothing from the old LiveCallSettings popover is rendered anywhere.
    expect(document.body.textContent).not.toContain("Marin (default)");
    expect(document.body.textContent).not.toContain("Read replies to typed messages");
    expect(document.body.textContent).not.toContain("When this is off, messages you type during a call");
  });

  it("gear → Call settings → Read aloud edits the ordinary chat read-aloud voice and provider without leaving the dialog", async () => {
    const MB_TTS = {
      configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合",
      model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv",
      voices: [{ id: "female-shaonv", label: "少女音" }, { id: "male-qn-qingse", label: "青涩青年" }],
    };
    const answer = (body: unknown, status = 200) => ({
      ok: status >= 200 && status < 300, status, statusText: status === 200 ? "OK" : "Not Found", headers: new Headers(), json: async () => body,
    }) as unknown as Response;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/config" && init?.method === "PUT") return answer({ tts: { ...MB_TTS, provider: "fish", source: "own", platformLabel: "Fish Audio", model: "s2.1-pro" } });
      if (path.startsWith("/api/tts/voices")) return answer({ voices: [] });
      if (path === "/api/speech/routing") return answer({}, 404);
      return answer({});
    });
    vi.stubGlobal("fetch", fetchMock);
    const dispatch = vi.fn();
    beginPendingCall();
    await renderRoleBar(storeWithLive(liveSettings(), dispatch, {}, { tts: MB_TTS }));
    const dialog = await openRoleDialog();
    expect(gear().getAttribute("aria-expanded")).toBe("true");
    // Still the same four call settings sections; the ordinary read-aloud controls live inside Read aloud.
    expect([...dialog.querySelectorAll("[data-call-role-tab]")].map((entry) => entry.getAttribute("data-call-role-tab"))).toEqual(["basic", "role", "voice", "read"]);
    await act(async () => { dialog.querySelector<HTMLButtonElement>('[data-call-role-tab="read"]')!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(dialog.querySelector('[data-call-role-panel="read"]')).not.toBeNull();
    const embedded = dialog.querySelector<HTMLElement>("[data-live-read-voice-settings]");
    expect(embedded).not.toBeNull();
    expect(embedded!.querySelector('[data-voice-route="mb"]')?.textContent).toContain("MengBot 聚合 · minimax-speech-2.8-hd · voice 少女音 (female-shaonv)");
    const voice = embedded!.querySelector<HTMLSelectElement>("select[data-voice-picker]")!;
    expect(voice.value).toBe("female-shaonv");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(voice, "male-qn-qingse");
      voice.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: bot.id, patch: { voice: "male-qn-qingse" } });
    const fish = [...embedded!.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')].find((entry) => entry.textContent?.trim() === "Fish Audio")!;
    expect(fish).toBeTruthy();
    await act(async () => { fish.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const put = fetchMock.mock.calls.find((call) => call[0] === "/api/config" && (call[1] as RequestInit | undefined)?.method === "PUT");
    expect(put).toBeTruthy();
    expect(JSON.parse(String((put![1] as RequestInit).body))).toEqual({ tts: { provider: "fish" }, ai: { caps: { tts: { mode: "fixed", modelId: "own:fish-audio", updatedAt: expect.any(Number) } } } });
    expect(dispatch).toHaveBeenCalledWith({ type: "configStatus", config: expect.objectContaining({ tts: expect.objectContaining({ provider: "fish" }) }) });
    // The gear-opened dialog stays open; its Live save would still send only live fields.
    expect(roleDialog()).toBe(dialog);
    expect(gear().getAttribute("aria-expanded")).toBe("true");
    expect(fetchMock.mock.calls.some((call) => call[0] === "/api/live/settings")).toBe(false);
  });

  it("closes from the close button and from Cancel, restoring focus to the gear without sending anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    beginPendingCall();
    await renderRoleBar(storeWithLive(liveSettings()));

    await openRoleDialog();
    await act(async () => { roleDialog()!.querySelector<HTMLButtonElement>("[data-call-role-close]")!.click(); });
    expect(roleDialog()).toBeNull();
    expect(document.activeElement).toBe(gear());
    expect(gear().getAttribute("aria-expanded")).toBe("false");

    await openRoleDialog();
    const cancel = [...roleDialog()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Cancel");
    expect(cancel).toBeTruthy();
    await act(async () => { cancel!.click(); });
    expect(roleDialog()).toBeNull();
    expect(document.activeElement).toBe(gear());
    expect(gear().getAttribute("aria-expanded")).toBe("false");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves the edited character with one PATCH /api/live/settings, keeping both tracks and memory, and closes back to the gear", async () => {
    const otherRole = { name: "另一个", type: "calm" };
    const live = liveSettings({ other: otherRole, atlas: { name: "旧角色" } });
    const seedVoice = domesticLiveProvider("volcengine")!.voices[0]!.id;
    const mossVoice = domesticLiveProvider("mengbot")!.voices[0]!.id;
    const advisorPrompt = CALL_ROLE_PRESETS.find((preset) => preset.id === "advisor")!.prompt;
    const gentlePrompt = CALL_ROLE_PRESETS.find((preset) => preset.id === "gentle")!.prompt;
    // The provider is mengbot without activeVoice, so the active line is inferred as MOSS: that set is edited and mirrored
    // at the top level, while Seeduplex keeps its own seeded set. Memory defaults travel with the role.
    const seedRole = { name: "旧角色", type: "gentle", prompt: gentlePrompt, voice: seedVoice, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true };
    const mossRole = { name: "旧角色", type: "advisor", prompt: advisorPrompt, voice: mossVoice, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true };
    const savedRole = {
      ...mossRole,
      tracks: { seeduplex: seedRole, moss: mossRole },
      memory: { historyTurns: 15, historyChars: 12000, includeLongTerm: true, rememberCall: true },
    };
    const updatedLive = { ...live, roles: { other: otherRole, atlas: savedRole } };
    const fetchMock = vi.fn(async () => ({
      ok: true, status: 200, statusText: "OK", headers: new Headers(), json: async () => ({ live: updatedLive }),
    }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const dispatch = vi.fn();
    beginPendingCall();
    const value = storeWithLive(live, dispatch);
    await renderRoleBar(value);

    const dialog = await openRoleDialog();
    await act(async () => { dialog.querySelector<HTMLButtonElement>('[data-call-role-tab="role"]')!.click(); });
    await act(async () => {
      dialog.querySelector<HTMLButtonElement>('[data-call-role-preset="advisor"]')!.click();
    });
    expect(dialog.querySelector('[data-call-role-preset="advisor"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(dialog.querySelector("[data-call-role-preview-name]")?.textContent).toBe("旧角色");
    const save = dialog.querySelector<HTMLButtonElement>("[data-call-role-save]")!;
    expect(save.disabled).toBe(false);
    await act(async () => {
      save.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/live/settings");
    expect(init.method).toBe("PATCH");
    // One merged body: the whole roles map with both tracks for this bot; other bots' roles stay untouched.
    expect(JSON.parse(String(init.body))).toEqual({ roles: { other: otherRole, atlas: savedRole } });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]![0]).toEqual({ type: "configStatus", config: { ...value.state.config, live: updatedLive } });
    expect(roleDialog()).toBeNull();
    expect(document.activeElement).toBe(gear());
    expect(gear().getAttribute("aria-expanded")).toBe("false");
  });

  it("closes the character dialog when the call stops running in this window", async () => {
    beginPendingCall();
    await renderRoleBar(storeWithLive(liveSettings()));
    await openRoleDialog();
    expect(host.querySelector("[data-call-role-gear]")).not.toBeNull();

    await act(async () => { await hangUpLiveCall(); });

    expect(roleDialog()).toBeNull();
    expect(host.querySelector("[data-call-role-gear]")).toBeNull();
  });
});

describe("LiveRoleDialog from bot settings", () => {
  it("keeps its plain footer wording when no live-call timing is passed, and still shows the real call voice model", async () => {
    await act(async () => {
      root.render(createElement(BotEditorStore, { value: storeWithLive(liveSettings()), children: createElement(LiveRoleDialog, { botId: bot.id, onClose: vi.fn() }) }));
    });
    const dialog = roleDialog();
    expect(dialog).not.toBeNull();
    expect(dialog!.querySelector('[role="dialog"]')?.getAttribute("data-call-role-apply-timing")).toBe("nextUtterance");
    expect(dialog!.querySelector("[data-call-role-footer]")?.textContent).toBe("Saved changes apply from your next call. Audio changes take effect right away, even during a call.");
    expect(dialog!.textContent).not.toContain("the call in progress is not affected");
    const pill = dialog!.querySelector("[data-call-role-model]");
    expect(pill?.textContent).toBe("Voice model · moss-vl-realtime-1.0");
    expect(pill?.textContent).not.toContain("opus-internal-7");
  });
});
