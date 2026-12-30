// @vitest-environment happy-dom
// The AI voice page is gone: its ordinary chat read-aloud settings now live in Call settings → Read aloud.
// These tests drive the real LiveRoleDialog and VoiceSettings through the existing save paths (updateBot and /api/config).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetSpeechRoutingCacheForTests } from "@/lib/speech-routing";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveActiveVoice, LiveSettings } from "../../shared/live-call-wire";
import { LiveRoleDialog } from "./LiveRoleDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const atlas: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "opus-internal-7" },
};
const seedVoice: LiveActiveVoice = {
  track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: "doubao-seed-duplex-1.2.6.1",
  voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
};
const live = (patch: Partial<LiveSettings> = {}): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, activeVoice: seedVoice, ...patch,
});
// The MengBot aggregate that is already connected for ordinary chat read-aloud; the user only picks a timbre.
const MB_TTS = {
  configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合",
  model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv",
  voices: [{ id: "female-shaonv", label: "少女音" }, { id: "male-qn-qingse", label: "青涩青年" }], price: "¥0.10/千字",
};
const FISH_TTS = {
  configured: true, ready: true, provider: "fish", voice: "fish-v", fishModel: "s2.1-pro", model: "s2.1-pro",
  source: "own", platformLabel: "Fish Audio", modelLabel: "Fish Audio", fishKey: "test-key",
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resetSpeechRoutingCacheForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetSpeechRoutingCacheForTests();
  vi.unstubAllGlobals();
});

const answer = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300, status, statusText: status === 200 ? "OK" : "Not Found", headers: new Headers(), json: async () => body,
}) as unknown as Response;
const renderDialog = async (settings: LiveSettings, config: Record<string, unknown>) => {
  const dispatch = vi.fn();
  const onClose = vi.fn();
  const value = {
    state: { ...initialState, bots: [atlas], instances: [], config: { live: settings, ...config } as AppState["config"] },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(LiveRoleDialog, { botId: atlas.id, onClose }) }));
  });
  const dialog = document.querySelector<HTMLElement>("[data-call-role-dialog]")!;
  return { dialog, dispatch, onClose, value };
};
const q = <T extends Element = HTMLElement>(scope: ParentNode, selector: string) => scope.querySelector<T>(selector);
const tab = (dialog: HTMLElement, id: string) => q<HTMLButtonElement>(dialog, "[data-call-role-tab=\"" + id + "\"]")!;
const settle = async (action: () => void) => { await act(async () => { action(); await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const callsTo = (fetchMock: ReturnType<typeof vi.fn>, path: string, method: string) => fetchMock.mock.calls.filter((call) => call[0] === path && ((call[1] as RequestInit | undefined)?.method ?? "GET") === method);
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

describe("Call settings dialog: ordinary chat read-aloud settings", () => {
  it("edits the read-aloud voice, provider and voice notes from the Read aloud tab through updateBot and /api/config", async () => {
    const settings = live();
    let configPut: Record<string, unknown> | undefined;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/config" && init?.method === "PUT") {
        configPut = JSON.parse(String(init.body));
        return answer({ tts: { ...MB_TTS, provider: "fish", source: "own", platformLabel: "Fish Audio", model: "s2.1-pro" } });
      }
      if (path.startsWith("/api/tts/voices")) return answer({ voices: [] });
      if (path === "/api/speech/routing") return answer({}, 404);
      return answer({});
    });
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch } = await renderDialog(settings, { tts: MB_TTS });
    await act(async () => { tab(dialog, "read").click(); await new Promise((resolve) => setTimeout(resolve, 0)); });

    // The real VoiceSettings sits inside the Read aloud panel of Call settings, showing the connected MengBot route.
    const embedded = q(dialog, "[data-live-read-voice-settings]")!;
    expect(embedded).not.toBeNull();
    expect(q(dialog, "[data-call-role-panel=\"read\"]")).not.toBeNull();
    expect(q(embedded, '[data-voice-route="mb"]')?.textContent).toContain("MengBot 聚合 · minimax-speech-2.8-hd · voice 少女音 (female-shaonv)");
    const voice = q<HTMLSelectElement>(embedded, "select[data-voice-picker]")!;
    expect(voice.value).toBe("female-shaonv");
    expect([...voice.options].map((entry) => entry.textContent)).toEqual(expect.arrayContaining(["少女音", "青涩青年"]));

    // Picking another ordinary read-aloud timbre is the bot patch, never the live-call PATCH.
    await settle(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(voice, "male-qn-qingse");
      voice.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { voice: "male-qn-qingse" } });
    expect(callsTo(fetchMock, "/api/live/settings", "PATCH")).toHaveLength(0);

    // Switching the ordinary read-aloud engine is the existing /api/config write: TTS provider plus its fixed caps, nothing else.
    const fish = [...embedded.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')].find((button) => button.textContent?.trim() === "Fish Audio")!;
    expect(fish).toBeTruthy();
    await settle(() => fish.click());
    const puts = callsTo(fetchMock, "/api/config", "PUT");
    expect(puts).toHaveLength(1);
    expect(configPut).toEqual({ tts: { provider: "fish" }, ai: { caps: { tts: { mode: "fixed", modelId: "own:fish-audio", updatedAt: expect.any(Number) } } } });
    expect(dispatch).toHaveBeenCalledWith({ type: "configStatus", config: expect.objectContaining({ tts: expect.objectContaining({ provider: "fish" }) }) });

    // Voice notes is a per-bot behaviour and stays a bot patch too.
    const notes = q<HTMLButtonElement>(q(dialog, "[data-live-read-voice-settings]")!, '[role="switch"][aria-label="Voice notes"]')!;
    expect(notes.getAttribute("aria-checked")).toBe("true");
    await settle(() => notes.click());
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { voiceNotes: false } });
    expect(callsTo(fetchMock, "/api/live/settings", "PATCH")).toHaveLength(0);
  });

  it("edits the ordinary read-aloud model for Fish Audio and saves it through the existing /api/config write", async () => {
    const settings = live();
    let configPut: Record<string, unknown> | undefined;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/config" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { tts?: Record<string, unknown> };
        configPut = body as Record<string, unknown>;
        return answer({ tts: { ...FISH_TTS, fishModel: body.tts?.fishModel } });
      }
      if (path.startsWith("/api/tts/voices")) return answer({ voices: [{ id: "fish-v", label: "Fish Voice" }] });
      if (path === "/api/speech/routing") return answer({}, 404);
      return answer({});
    });
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch } = await renderDialog(settings, { tts: FISH_TTS });
    await act(async () => { tab(dialog, "read").click(); await new Promise((resolve) => setTimeout(resolve, 0)); });

    const embedded = q(dialog, "[data-live-read-voice-settings]")!;
    const model = q<HTMLSelectElement>(embedded, 'select[aria-label="Fish Audio model"]')!;
    expect(model).not.toBeNull();
    expect(model.value).toBe("s2.1-pro");
    expect([...model.options].map((option) => option.value)).toEqual(["s2.1-pro", "s2.1-pro-free"]);

    await settle(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(model, "s2.1-pro-free");
      model.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(configPut).toEqual({ tts: { fishModel: "s2.1-pro-free" } });
    expect(callsTo(fetchMock, "/api/config", "PUT")).toHaveLength(1);
    expect(callsTo(fetchMock, "/api/live/settings", "PATCH")).toHaveLength(0);
    expect(dispatch).toHaveBeenCalledWith({ type: "configStatus", config: expect.objectContaining({ tts: expect.objectContaining({ fishModel: "s2.1-pro-free" }) }) });
  });

  it("keeps bot voice patches and Live call edits separate in one session: Save sends only the typed-call reading field", async () => {
    const settings = live();
    const updatedLive = { ...settings, readTypedReplies: false };
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/live/settings" && init?.method === "PATCH") return answer({ live: updatedLive });
      if (path.startsWith("/api/tts/voices")) return answer({ voices: [] });
      if (path === "/api/speech/routing") return answer({}, 404);
      return answer({});
    });
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch, onClose, value } = await renderDialog(settings, { tts: MB_TTS });
    await act(async () => { tab(dialog, "read").click(); await new Promise((resolve) => setTimeout(resolve, 0)); });

    // Automatic read-aloud replies and the ordinary voice are bot patches; typed-call reading is a Live field.
    await settle(() => q<HTMLButtonElement>(dialog, "[data-live-read-auto-replies]")!.click());
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { speakReplies: true } });
    const voice = q<HTMLSelectElement>(q(dialog, "[data-live-read-voice-settings]")!, "select[data-voice-picker]")!;
    await settle(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(voice, "male-qn-qingse");
      voice.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { voice: "male-qn-qingse" } });
    await settle(() => q<HTMLButtonElement>(dialog, "[data-live-read-typed-replies]")!.click());
    await settle(() => q<HTMLButtonElement>(dialog, "[data-call-role-save]")!.click());

    const patches = callsTo(fetchMock, "/api/live/settings", "PATCH");
    expect(patches).toHaveLength(1);
    expect(bodyOf(patches[0]!)).toEqual({ readTypedReplies: false });
    expect(dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { ...value.state.config, live: updatedLive } });
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { speakReplies: true } });
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { voice: "male-qn-qingse" } });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
