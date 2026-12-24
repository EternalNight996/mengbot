// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveActiveVoice, LiveRole, LiveSettings } from "../../shared/live-call-wire";
import { AiVoicePage } from "./AiVoicePage";
import { CALL_ROLE_PRESETS } from "./LiveRoleDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOSS_1 = domesticLiveProvider("mengbot")!.voices[0]!.id;
const MOSS_2 = domesticLiveProvider("mengbot")!.voices[1]!.id;
const SEED_1 = domesticLiveProvider("volcengine")!.voices[0]!.id;
const SEED_2 = domesticLiveProvider("volcengine")!.voices[1]!.id;
const SEED_3 = domesticLiveProvider("volcengine")!.voices[2]!.id;
const GENTLE = CALL_ROLE_PRESETS.find((preset) => preset.id === "gentle")!.prompt;
const DEFAULT_GREETING = "您好，我是{name}，请问有什么可以帮到您？";

const bot = (id: string, name: string): Bot => ({
  id, threadId: "thread-" + id, name, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "opus-internal-7" },
});
const atlas = bot("atlas", "Atlas");
const luna = bot("luna", "Luna");
const activeSeed: LiveActiveVoice = {
  track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: "doubao-seed-duplex-1.2.6.1",
  voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
};
const live = (patch: Partial<LiveSettings> = {}): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, activeVoice: activeSeed,
  roles: {
    atlas: { name: "小梦", tracks: { seeduplex: { voice: SEED_1 }, moss: { voice: MOSS_1 } }, memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: true } },
    luna: { name: "露娜", tracks: { seeduplex: { voice: SEED_2 }, moss: { voice: MOSS_2 } } },
  },
  ...patch,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const renderPage = async (settings: LiveSettings, extra: Partial<AppState> = {}, extraConfig: Record<string, unknown> = {}) => {
  const dispatch = vi.fn();
  const value = {
    state: { ...initialState, bots: [atlas, luna], selectedId: "atlas", ...extra, config: { live: settings, ...extraConfig } as AppState["config"] },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(AiVoicePage) }));
  });
  return { dispatch, value, page: document.querySelector<HTMLElement>("[data-ai-voice-page]")! };
};
const q = <T extends Element = HTMLElement>(scope: ParentNode, selector: string) => scope.querySelector<T>(selector);
const option = (scope: ParentNode, attr: string, id: string) => q(scope, "[" + attr + "=\"" + id + "\"]");
const click = async (element: Element | null | undefined) => {
  expect(element, "element to click").toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); });
};
const select = async (element: HTMLSelectElement | null, value: string) => {
  expect(element, "select").toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(element, value);
    element!.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const respondWith = (updatedLive: LiveSettings) => vi.fn(async (..._args: unknown[]) => ({
  ok: true, status: 200, statusText: "OK", headers: new Headers(), json: async () => ({ live: updatedLive }),
}) as unknown as Response);
const lastLiveCall = (fetchMock: ReturnType<typeof vi.fn>) => {
  const calls = fetchMock.mock.calls.filter((call) => call[0] === "/api/live/settings");
  expect(calls).toHaveLength(1);
  const [, init] = calls[0] as unknown as [string, RequestInit];
  expect(init.method).toBe("PATCH");
  return JSON.parse(String(init.body));
};

describe("AI voice page", () => {
  it("opens on the selected bot's Voice settings, edits the same live role as the dialog and saves both tracks in one PATCH", async () => {
    const settings = live();
    const expectedSeed = { name: "小梦", type: "gentle", prompt: GENTLE, voice: SEED_3, greeting: DEFAULT_GREETING, greetingEnabled: true };
    const expectedMoss = { name: "小梦", type: "gentle", prompt: GENTLE, voice: MOSS_1, greeting: DEFAULT_GREETING, greetingEnabled: true };
    const expectedAtlas: LiveRole = { ...expectedSeed, tracks: { seeduplex: expectedSeed, moss: expectedMoss }, memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: true } };
    const updatedLive = { ...settings, roles: { atlas: expectedAtlas, luna: settings.roles!.luna! } };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { page, dispatch, value } = await renderPage(settings);

    expect(page.tagName).toBe("MAIN");
    expect(q(page, "h1")?.textContent).toBe("AI voice");
    expect(page.textContent).toContain("One page for the voice that speaks on calls and the voice that reads text aloud.");
    expect(document.querySelector("[data-call-role-dialog]")).toBeNull();
    const botSelect = q<HTMLSelectElement>(page, "[data-ai-voice-bot]")!;
    expect(botSelect.tagName).toBe("SELECT");
    expect(botSelect.id).toBe("ai-voice-bot");
    expect(botSelect.value).toBe("atlas");
    expect([...botSelect.options].map((o) => o.textContent)).toEqual(["Atlas", "Luna"]);
    // The Bot picker is the shared styled Select: a native select with appearance-none, a menu-coloured option list and a chevron in its wrapper.
    expect(botSelect.className).toContain("appearance-none");
    expect(botSelect.className).toContain("[&_option]:bg-menu");
    expect(botSelect.className).toContain("[&_option]:text-ink");
    expect(botSelect.className).toContain("py-1.5");
    const botSelectShell = botSelect.parentElement!;
    expect(botSelectShell.tagName).toBe("DIV");
    expect(botSelectShell.className).toContain("relative");
    expect(botSelectShell.className).toContain("max-w-[280px]");
    expect(botSelectShell.querySelector("svg")).not.toBeNull();
    // Two tabs, Voice settings first.
    expect([...page.querySelectorAll("[data-ai-voice-tab]")].map((el) => el.getAttribute("data-ai-voice-tab"))).toEqual(["voice", "read"]);
    expect(option(page, "data-ai-voice-tab", "voice")?.getAttribute("aria-selected")).toBe("true");
    expect(q(page, '[data-ai-voice-panel="voice"]')).not.toBeNull();
    expect(q(page, "[data-live-read-section]")).toBeNull();
    expect(page.textContent).toContain("These are the same settings as Voice settings in the Call settings dialog; saving here updates both sides.");

    // Real active line and this bot's saved Seeduplex voice.
    expect(q(page, '[data-live-track-cards="voice"] [data-live-track="seeduplex"]')?.textContent).toContain("doubao-seed-duplex-1.2.6.1");
    expect(option(page, "data-live-voice-track", "seeduplex")?.getAttribute("aria-checked")).toBe("true");
    expect(option(page, "data-call-role-voice", SEED_1)?.getAttribute("aria-checked")).toBe("true");
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("clean");
    expect(q<HTMLButtonElement>(page, "[data-ai-voice-save]")?.disabled).toBe(true);

    // Change only the Seeduplex voice; the page becomes dirty and Save enables.
    await click(option(page, "data-call-role-voice", SEED_3));
    expect(option(page, "data-call-role-voice", SEED_3)?.getAttribute("aria-checked")).toBe("true");
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("unsaved");
    expect(q<HTMLButtonElement>(page, "[data-ai-voice-save]")?.disabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    await click(q(page, "[data-ai-voice-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const body = lastLiveCall(fetchMock);
    // Whole roles map: this bot's both tracks with memory kept, the other bot untouched.
    expect(body).toEqual({ roles: { atlas: expectedAtlas, luna: settings.roles!.luna! } });
    expect(body.roles.atlas.voice).toBe(SEED_3);
    expect(body.roles.atlas.tracks.moss.voice).toBe(MOSS_1);
    expect(body).not.toHaveProperty("readTypedReplies");
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "configStatus", config: { ...value.state.config, live: updatedLive } });
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("saved");
    expect(q<HTMLButtonElement>(page, "[data-ai-voice-save]")?.disabled).toBe(true);
  });

  it("switches the bot context, reseeding from the chosen bot's own saved track voices", async () => {
    let { page } = await renderPage(live());
    expect(page.getAttribute("data-ai-voice-bot-id")).toBe("atlas");
    expect(option(page, "data-call-role-voice", SEED_1)?.getAttribute("aria-checked")).toBe("true");
    await select(q<HTMLSelectElement>(page, "[data-ai-voice-bot]"), "luna");
    // The editor is keyed by bot, so the page element is replaced on a bot switch.
    page = q(document, "[data-ai-voice-page]")!;
    expect(page.getAttribute("data-ai-voice-bot-id")).toBe("luna");
    expect(q<HTMLSelectElement>(page, "[data-ai-voice-bot]")?.value).toBe("luna");
    expect(option(page, "data-call-role-voice", SEED_2)?.getAttribute("aria-checked")).toBe("true");
    expect(option(page, "data-call-role-voice", SEED_1)?.getAttribute("aria-checked")).toBe("false");
    // MOSS track belongs to Luna too.
    await click(option(page, "data-live-voice-track", "moss"));
    expect(option(page, "data-call-role-voice", MOSS_2)?.getAttribute("aria-checked")).toBe("true");
    // Seeduplex voices are not offered on the MOSS track at all.
    expect(option(page, "data-call-role-voice", SEED_2)).toBeNull();
  });

  it("Read aloud tab embeds the same read-aloud settings, patches the bot's auto-read switch directly and saves typed-call reading", async () => {
    const settings = live();
    const updatedLive = { ...settings, readTypedReplies: false };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { page, dispatch } = await renderPage(settings, {}, { tts: { configured: false, provider: "elevenlabs" } });

    await click(option(page, "data-ai-voice-tab", "read"));
    expect(option(page, "data-ai-voice-tab", "read")?.getAttribute("aria-selected")).toBe("true");
    expect(q(page, '[data-ai-voice-panel="read"]')).not.toBeNull();
    expect(q(page, "[data-live-voice-section]")).toBeNull();
    expect(q(page, "[data-live-read-section]")).not.toBeNull();
    expect(page.textContent).toContain("These are the same settings as Read aloud in the Call settings dialog");

    // Automatic read-aloud replies belong to the bot: an optimistic updateBot patch, not the live draft.
    const auto = q<HTMLButtonElement>(page, "[data-live-read-auto-replies]")!;
    expect(auto.getAttribute("aria-checked")).toBe("false");
    await click(auto);
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { speakReplies: true } });
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("clean");

    // The read-aloud voice settings are the existing component embedded, not a second picker.
    const embedded = q(page, "[data-live-read-voice-settings]");
    expect(embedded).not.toBeNull();
    expect(embedded!.querySelectorAll('[role="switch"]').length).toBeGreaterThanOrEqual(2);

    // Reading typed text during a call is a global Live field in the shared draft, saved from this page.
    const typed = q<HTMLButtonElement>(page, "[data-live-read-typed-replies]")!;
    expect(typed.getAttribute("aria-checked")).toBe("true");
    await click(typed);
    expect(q(page, "[data-live-read-typed-replies]")?.getAttribute("aria-checked")).toBe("false");
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("unsaved");
    expect(q<HTMLButtonElement>(page, "[data-ai-voice-save]")?.disabled).toBe(false);

    await click(q(page, "[data-ai-voice-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(lastLiveCall(fetchMock)).toEqual({ readTypedReplies: false });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "configStatus", config: expect.objectContaining({ live: updatedLive }) });
    expect(q(page, "[data-ai-voice-status]")?.getAttribute("data-ai-voice-status")).toBe("saved");
  });

  it("shows an honest empty state when there is no bot to configure yet", async () => {
    const { page } = await renderPage(live({ roles: {} }), { bots: [], selectedId: "" });
    expect(q(page, "[data-ai-voice-empty]")?.textContent).toContain("No bots yet");
    expect(q(page, "[data-ai-voice-empty]")?.textContent).toContain("Create a bot first");
    expect(q(page, "[data-ai-voice-bot]")).toBeNull();
    expect(q(page, "[data-ai-voice-tab]")).toBeNull();
    expect(q(page, "[data-ai-voice-save]")).toBeNull();
    expect(q(page, "[data-live-voice-section]")).toBeNull();
  });

  it("shows the MOSS custom UUID validation on the page too and keeps Save disabled until it is valid", async () => {
    const { page } = await renderPage(live());
    await click(option(page, "data-live-voice-track", "moss"));
    await click(option(page, "data-call-role-voice", "__custom__"));
    expect(q<HTMLButtonElement>(page, "[data-ai-voice-save]")?.disabled).toBe(true);
    expect(q(page, "[data-ai-voice-voice-error]")?.textContent).toContain("Enter a UUID in 8-4-4-4-12 form");
    expect(q(page, "[data-call-role-custom-voice]")).not.toBeNull();
  });
});