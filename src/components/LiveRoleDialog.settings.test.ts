// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LIVE_AUDIO_PREFERENCES_KEY, liveAudioPreferences, resetLiveAudioPreferences } from "@/lib/live-audio-prefs";
import { BotEditorStore, initialState, type AppState, type Bot } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveActiveVoice, LiveRole, LiveSettings } from "../../shared/live-call-wire";
import { CALL_ROLE_PRESETS, DEFAULT_CALL_GREETING, LiveRoleDialog } from "./LiveRoleDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOSS_1 = domesticLiveProvider("mengbot")!.voices[0]!.id;
const MOSS_2 = domesticLiveProvider("mengbot")!.voices[1]!.id;
const SEED_1 = domesticLiveProvider("volcengine")!.voices[0]!.id;
const SEED_2 = domesticLiveProvider("volcengine")!.voices[1]!.id;
const SEED_3 = domesticLiveProvider("volcengine")!.voices[2]!.id;
const CUSTOM_UUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const GENTLE = CALL_ROLE_PRESETS.find((preset) => preset.id === "gentle")!.prompt;
const CALM = CALL_ROLE_PRESETS.find((preset) => preset.id === "calm")!.prompt;
const DEFAULT_MEMORY = { historyTurns: 15, historyChars: 12000, includeLongTerm: true, rememberCall: true };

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

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resetLiveAudioPreferences();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetLiveAudioPreferences();
  vi.unstubAllGlobals();
});

const renderDialog = async (settings: LiveSettings, extraConfig: Record<string, unknown> = {}) => {
  const dispatch = vi.fn();
  const onClose = vi.fn();
  const value = {
    state: { ...initialState, bots: [atlas], instances: [], config: { live: settings, ...extraConfig } as AppState["config"] },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(LiveRoleDialog, { botId: atlas.id, onClose }) }));
  });
  return { dialog: document.querySelector<HTMLElement>("[data-call-role-dialog]")!, dispatch, onClose, value };
};
const click = async (element: Element | null | undefined) => {
  expect(element, "element to click").toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); });
};
const fill = async (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null, value: string) => {
  expect(element, "field to fill").toBeTruthy();
  await act(async () => {
    const proto = element!.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : element!.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element!.dispatchEvent(new Event(element!.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};
const respondWith = (updatedLive: LiveSettings) => vi.fn(async (..._args: unknown[]) => ({
  ok: true, status: 200, statusText: "OK", headers: new Headers(), json: async () => ({ live: updatedLive }),
}) as unknown as Response);
const q = <T extends Element = HTMLElement>(dialog: HTMLElement, selector: string) => dialog.querySelector<T>(selector);
const tab = (dialog: HTMLElement, id: string) => q<HTMLButtonElement>(dialog, "[data-call-role-tab=\"" + id + "\"]");
const option = <T extends Element = HTMLElement>(dialog: HTMLElement, attr: string, id: string) => q<T>(dialog, "[" + attr + "=\"" + id + "\"]");

describe("Call settings dialog: Basics", () => {
  it("applies local audio preferences immediately, persists them locally and disables noise levels while the gate is off", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch } = await renderDialog(live());

    const noise = q<HTMLButtonElement>(dialog, "[data-live-audio-noise-toggle]")!;
    expect(noise.getAttribute("role")).toBe("switch");
    expect(noise.getAttribute("aria-checked")).toBe("true");
    expect(option(dialog, "data-live-audio-noise-level", "standard")?.getAttribute("aria-checked")).toBe("true");
    const micGain = q<HTMLInputElement>(dialog, "[data-live-audio-mic-gain]")!;
    const playback = q<HTMLInputElement>(dialog, "[data-live-audio-playback-volume]")!;
    expect(micGain.value).toBe("100");
    expect(micGain.type).toBe("range");
    expect(micGain.min).toBe("50");
    expect(micGain.max).toBe("200");
    expect(q(dialog, "[data-live-audio-mic-gain-value]")?.textContent).toBe("100%");
    expect(playback.value).toBe("100");
    expect(playback.min).toBe("0");
    expect(playback.max).toBe("150");
    expect(q(dialog, "[data-live-audio-playback-volume-value]")?.textContent).toBe("100%");

    // Turning the near-field gate off writes "off" locally right away and locks every level button.
    await click(noise);
    expect(noise.getAttribute("aria-checked")).toBe("false");
    expect(liveAudioPreferences().noiseSuppression).toBe("off");
    expect(option(dialog, "data-live-audio-noise-level", "off")?.getAttribute("aria-checked")).toBe("true");
    for (const level of ["off", "weak", "standard", "strong"]) {
      expect(option<HTMLButtonElement>(dialog, "data-live-audio-noise-level", level)?.disabled).toBe(true);
    }
    expect(q(dialog, "[data-live-audio-noise-note]")?.textContent).toContain("Near-field voice is off");

    // Turning it back on restores a working level (standard by default) and enables the buttons.
    await click(noise);
    expect(noise.getAttribute("aria-checked")).toBe("true");
    expect(liveAudioPreferences().noiseSuppression).toBe("standard");
    expect(option<HTMLButtonElement>(dialog, "data-live-audio-noise-level", "strong")?.disabled).toBe(false);
    await click(option(dialog, "data-live-audio-noise-level", "strong"));
    expect(liveAudioPreferences().noiseSuppression).toBe("strong");
    expect(option(dialog, "data-live-audio-noise-level", "strong")?.getAttribute("aria-checked")).toBe("true");
    await click(option(dialog, "data-live-audio-noise-level", "weak"));
    expect(liveAudioPreferences().noiseSuppression).toBe("weak");

    // Sliders persist through the shared local preference store.
    await fill(micGain, "150");
    expect(liveAudioPreferences().micGainPercent).toBe(150);
    expect(q(dialog, "[data-live-audio-mic-gain-value]")?.textContent).toBe("150%");
    await fill(playback, "130");
    expect(liveAudioPreferences().playbackVolumePercent).toBe(130);
    expect(q(dialog, "[data-live-audio-playback-volume-value]")?.textContent).toBe("130%");
    expect(JSON.parse(localStorage.getItem(LIVE_AUDIO_PREFERENCES_KEY)!)).toEqual({ noiseSuppression: "weak", micGainPercent: 150, playbackVolumePercent: 130 });

    // None of this waited for Save and nothing was sent anywhere.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();

    // Interruption is described honestly as always on; devices and speaking rate are named as not yet adjustable, with no fake controls.
    expect(q(dialog, '[data-live-audio-interrupt="always"]')?.textContent).toBe("Always on");
    expect(q(dialog, '[role="switch"][aria-label="Allow interruptions"]')).toBeNull();
    expect(q(dialog, "[data-live-audio-later]")?.textContent).toContain("Microphone and speaker choice and call speaking rate are not adjustable in this version");
    expect(dialog.textContent).toContain("This version supports keyword interruptions");
  });

  it("saves memory, action permission and idle hang-up as one merged PATCH with whole maps", async () => {
    const otherRole: LiveRole = { name: "另一个", type: "calm" };
    const settings = live({ roles: { other: otherRole } });
    const expectedRole: LiveRole = {
      name: "小梦", type: "gentle", prompt: GENTLE, voice: SEED_1, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true,
      tracks: {
        seeduplex: { name: "小梦", type: "gentle", prompt: GENTLE, voice: SEED_1, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true },
        moss: { name: "小梦", type: "gentle", prompt: GENTLE, voice: MOSS_1, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true },
      },
      memory: { historyTurns: 5, historyChars: 8000, includeLongTerm: false, rememberCall: false },
    };
    const updatedLive = { ...settings, roles: { other: otherRole, atlas: expectedRole }, allowCallActions: { atlas: false }, idleMinutes: 10 };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch, onClose, value } = await renderDialog(settings);

    // Defaults come from the shared memory resolver; permission is on by default until this bot is explicitly turned off.
    expect(option(dialog, "data-live-memory-turns", "15")?.getAttribute("aria-checked")).toBe("true");
    const charsInput = q<HTMLInputElement>(dialog, "[data-live-memory-chars]")!;
    expect(charsInput.value).toBe("12000");
    expect(charsInput.min).toBe("2000");
    expect(charsInput.max).toBe("30000");
    expect(charsInput.step).toBe("1000");
    expect(q(dialog, "[data-live-memory-long-term]")?.getAttribute("aria-checked")).toBe("true");
    expect(q(dialog, "[data-live-memory-remember-call]")?.getAttribute("aria-checked")).toBe("true");
    expect(q(dialog, "[data-live-allow-call-actions]")?.getAttribute("aria-checked")).toBe("true");
    expect(q(dialog, "[data-live-allow-call-actions-help]")?.textContent).toContain("This is on by default.");
    expect(q<HTMLSelectElement>(dialog, "[data-live-idle-minutes]")?.value).toBe("5");

    await click(option(dialog, "data-live-memory-turns", "5"));
    expect(option(dialog, "data-live-memory-turns", "5")?.getAttribute("aria-checked")).toBe("true");
    expect(option(dialog, "data-live-memory-turns", "15")?.getAttribute("aria-checked")).toBe("false");
    await fill(charsInput, "8000");
    expect(q(dialog, "[data-live-memory-chars-value]")?.textContent).toBe("8000 chars");
    await click(q(dialog, "[data-live-memory-long-term]"));
    await click(q(dialog, "[data-live-memory-remember-call]"));
    expect(q(dialog, "[data-live-memory-long-term]")?.getAttribute("aria-checked")).toBe("false");
    expect(q(dialog, "[data-live-memory-remember-call]")?.getAttribute("aria-checked")).toBe("false");

    // Turn this bot off explicitly: the switch goes off, the copy explains it is scoped to this bot, and the PATCH carries false.
    await click(q(dialog, "[data-live-allow-call-actions]"));
    expect(q(dialog, "[data-live-allow-call-actions]")?.getAttribute("aria-checked")).toBe("false");
    expect(q(dialog, "[data-live-allow-call-actions-help]")?.textContent).toContain("Off: during a call it can only talk and cannot touch any tool or switch. This is only for this bot");
    expect(q(dialog, "[data-live-allow-call-actions-track]")?.textContent).toContain("only 豆包 Seeduplex calls can act for you");
    // There is no fake two-mode approval picker: only the one real switch exists.
    expect(q(dialog, '[data-live-permissions-card] [role="radiogroup"]')).toBeNull();

    const idle = q<HTMLSelectElement>(dialog, "[data-live-idle-minutes]")!;
    await fill(idle, "10");
    expect(idle.value).toBe("10");

    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/live/settings");
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ roles: { other: otherRole, atlas: expectedRole }, allowCallActions: { atlas: false }, idleMinutes: 10 });
    expect(body).not.toHaveProperty("readTypedReplies");
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "configStatus", config: { ...value.state.config, live: updatedLive } });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("lets the person choose interjecting (the default) or queueing for messages sent during a live call, and saves the choice", async () => {
    const settings = live();
    const updatedLive = { ...settings, callFollowUp: "queue" as const };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, dispatch, onClose, value } = await renderDialog(settings);
    const steer = option<HTMLButtonElement>(dialog, "data-live-follow-up", "steer");
    const queue = option<HTMLButtonElement>(dialog, "data-live-follow-up", "queue");
    expect(steer?.getAttribute("role")).toBe("radio");
    expect(steer?.getAttribute("aria-checked")).toBe("true");
    expect(queue?.getAttribute("aria-checked")).toBe("false");
    expect(q(dialog, "[data-live-follow-up-help]")?.textContent).toContain("folded into the bot's ongoing work");
    expect(q(dialog, "[data-live-follow-up-fallback]")?.textContent).toContain("queued the usual way, so nothing is lost");

    await click(queue);
    expect(steer?.getAttribute("aria-checked")).toBe("false");
    expect(queue?.getAttribute("aria-checked")).toBe("true");
    expect(q(dialog, "[data-live-follow-up-help]")?.textContent).toContain("finishes what it is doing first");

    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/live/settings");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ callFollowUp: "queue" });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "configStatus", config: { ...value.state.config, live: updatedLive } });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on Cancel without sending unsaved memory edits anywhere", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, onClose, dispatch } = await renderDialog(live({ idleMinutes: 15 }));
    await click(option(dialog, "data-live-memory-turns", "5"));
    const cancel = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Cancel");
    await click(cancel);
    expect(onClose).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("Call settings dialog: Character", () => {
  const storedRole: LiveRole = {
    name: "旧顶层名", type: "gentle", prompt: "旧顶层口吻", voice: SEED_1, greeting: "旧顶层开场 {name}", greetingEnabled: true,
    tracks: {
      seeduplex: { name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greeting: "豆包开场 {name}", greetingEnabled: false },
      moss: { name: "MOSS 小梦", type: "energetic", prompt: "MOSS 口吻", voice: MOSS_2, greeting: "MOSS开场 {name}", greetingEnabled: true },
    },
    memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: false },
  };

  it("edits each track independently, shows the active line's set first and saves both sets without overwriting the other", async () => {
    const settings = live({ roles: { atlas: storedRole } });
    const expectedSeed = { name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greeting: "豆包新开场 {name}", greetingEnabled: true };
    const expectedMoss = { name: "MOSS新名", type: "calm", prompt: CALM, voice: MOSS_2, greeting: "MOSS开场 {name}", greetingEnabled: true };
    const expectedRole: LiveRole = { ...expectedSeed, tracks: { seeduplex: expectedSeed, moss: expectedMoss }, memory: storedRole.memory };
    const updatedLive = { ...settings, roles: { atlas: expectedRole } };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { dialog, onClose } = await renderDialog(settings);
    await click(tab(dialog, "role"));

    // The active Seeduplex set is selected on the two line cards and fills the form.
    expect(option(dialog, "data-live-track", "seeduplex")?.getAttribute("aria-pressed")).toBe("true");
    expect(option(dialog, "data-live-track", "moss")?.getAttribute("aria-pressed")).toBe("false");
    expect(q(dialog, "[data-live-track-active]")?.getAttribute("data-live-track-active")).toBe("seeduplex");
    expect(q(dialog, "[data-live-role-active-note]")?.textContent).toContain("This call runs on 豆包 Seeduplex");
    expect(q(dialog, "[data-live-role-editing-note]")?.textContent).toContain("You are editing the 豆包 Seeduplex set");
    expect(q<HTMLInputElement>(dialog, "[data-call-role-name]")?.value).toBe("豆包小光");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-prompt]")?.value).toBe("豆包口吻");
    expect(option(dialog, "data-call-role-preset", "advisor")?.getAttribute("aria-pressed")).toBe("true");
    expect(q(dialog, "[data-live-role-prompt-hint]")?.textContent).toContain("The 豆包 Seeduplex voice model reads this and answers directly in character.");
    expect(q(dialog, "[data-call-role-preview-name]")?.textContent).toBe("豆包小光");
    expect(q(dialog, "[data-call-role-preview-voice]")?.textContent).toBe("小天 2.0（男声）");
    expect(q(dialog, "[data-call-role-preview-greeting]")?.textContent).toContain("Opening greeting is off");
    expect(q(dialog, "[data-call-role-greeting-toggle]")?.getAttribute("aria-checked")).toBe("false");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-greeting]")?.disabled).toBe(true);

    // Switch to MOSS: its own fields show, untouched by the Seeduplex set.
    await click(option(dialog, "data-live-track", "moss"));
    expect(option(dialog, "data-live-track", "moss")?.getAttribute("aria-pressed")).toBe("true");
    expect(q(dialog, "[data-live-role-editing-note]")?.textContent).toContain("You are editing the MOSS set");
    expect(q<HTMLInputElement>(dialog, "[data-call-role-name]")?.value).toBe("MOSS 小梦");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-prompt]")?.value).toBe("MOSS 口吻");
    expect(option(dialog, "data-call-role-preset", "energetic")?.getAttribute("aria-pressed")).toBe("true");
    expect(q(dialog, "[data-live-role-prompt-hint]")?.textContent).toContain("On MOSS calls the bot's own AI answers with this character");
    expect(q(dialog, "[data-call-role-preview-name]")?.textContent).toBe("MOSS 小梦");
    expect(q(dialog, "[data-call-role-preview-voice]")?.textContent).toBe("沐沐（男声）");
    expect(q(dialog, "[data-call-role-preview-greeting]")?.textContent).toBe("MOSS开场 MOSS 小梦");
    expect(q(dialog, "[data-call-role-greeting-toggle]")?.getAttribute("aria-checked")).toBe("true");

    // Rename and change the preset on MOSS only.
    await fill(q<HTMLInputElement>(dialog, "[data-call-role-name]"), "MOSS新名");
    await click(option(dialog, "data-call-role-preset", "calm"));
    expect(q(dialog, "[data-call-role-preview-name]")?.textContent).toBe("MOSS新名");
    expect(q(dialog, "[data-call-role-preview-greeting]")?.textContent).toBe("MOSS开场 MOSS新名");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-prompt]")?.value).toBe(CALM);

    // Back to Seeduplex: its values are still the originals, then re-enable its greeting and edit the text.
    await click(option(dialog, "data-live-track", "seeduplex"));
    expect(q<HTMLInputElement>(dialog, "[data-call-role-name]")?.value).toBe("豆包小光");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-prompt]")?.value).toBe("豆包口吻");
    await click(q(dialog, "[data-call-role-greeting-toggle]"));
    expect(q(dialog, "[data-call-role-greeting-toggle]")?.getAttribute("aria-checked")).toBe("true");
    expect(q<HTMLTextAreaElement>(dialog, "[data-call-role-greeting]")?.disabled).toBe(false);
    await fill(q<HTMLTextAreaElement>(dialog, "[data-call-role-greeting]"), "豆包新开场 {name}");
    expect(q(dialog, "[data-call-role-preview-greeting]")?.textContent).toBe("豆包新开场 豆包小光");

    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toEqual({ roles: { atlas: expectedRole } });
    // The active Seeduplex set is mirrored at the top level; MOSS's edited set stays only in its track.
    expect(body.roles.atlas.voice).toBe(SEED_2);
    expect(body.roles.atlas.tracks.moss).toEqual(expectedMoss);
    // Memory shared with the basics tab survived the character edit untouched.
    expect(body.roles.atlas.memory).toEqual(storedRole.memory);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("lets MOSS keep a custom UUID and blocks saving until the typed id is a valid UUID", async () => {
    const settings = live();
    const updatedLive = { ...settings, roles: { atlas: { tracks: { seeduplex: {}, moss: { voice: CUSTOM_UUID } } } } };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    const { dialog } = await renderDialog(settings);
    await click(tab(dialog, "voice"));
    await click(option(dialog, "data-live-voice-track", "moss"));
    await click(option(dialog, "data-call-role-voice", "__custom__"));
    const input = q<HTMLInputElement>(dialog, "[data-call-role-custom-voice]")!;
    expect(input).not.toBeNull();
    expect(q(dialog, "[data-call-role-save]")?.hasAttribute("disabled")).toBe(true);
    expect(q(dialog, "[data-live-custom-voice-invalid]")?.textContent).toContain("Enter a UUID in 8-4-4-4-12 form");
    expect(option(dialog, "data-call-role-voice", "__custom__")?.getAttribute("aria-checked")).toBe("true");

    await fill(input, "not-a-uuid");
    expect(q(dialog, "[data-call-role-save]")?.hasAttribute("disabled")).toBe(true);
    expect(q(dialog, "[data-live-custom-voice-invalid]")).not.toBeNull();

    await fill(input, CUSTOM_UUID);
    expect(q(dialog, "[data-live-custom-voice-invalid]")).toBeNull();
    expect(q(dialog, "[data-live-custom-voice-note]")?.textContent).toContain("not in the built-in list");
    expect(q(dialog, "[data-call-role-save]")?.hasAttribute("disabled")).toBe(false);
    expect(option(dialog, "data-call-role-voice", "__custom__")?.getAttribute("aria-checked")).toBe("true");

    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(Object.keys(body)).toEqual(["roles"]);
    expect(body.roles.atlas.tracks.moss.voice).toBe(CUSTOM_UUID);
    // Active line is Seeduplex, so the top-level voice mirrors Seeduplex's default, never the MOSS UUID.
    expect(body.roles.atlas.voice).toBe(SEED_1);
  });
});

describe("Call settings dialog: Voice", () => {
  it("shows the real voice line, offers only Seeduplex voices on Seeduplex and saves each track's choice independently", async () => {
    const settings = live({ roles: { atlas: { name: "小梦", tracks: { seeduplex: { voice: SEED_1 }, moss: { voice: MOSS_1 } } } } });
    const expectedSeed = { name: "小梦", type: "gentle", prompt: GENTLE, voice: SEED_3, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true };
    const expectedMoss = { name: "小梦", type: "gentle", prompt: GENTLE, voice: MOSS_2, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true };
    const expectedRole: LiveRole = { ...expectedSeed, tracks: { seeduplex: expectedSeed, moss: expectedMoss }, memory: DEFAULT_MEMORY };
    const fetchMock = respondWith({ ...settings, roles: { atlas: expectedRole } });
    vi.stubGlobal("fetch", fetchMock);
    const { dialog } = await renderDialog(settings);
    await click(tab(dialog, "voice"));

    // The tab explains in place what it owns now that the AI voice page is gone; no copy points at a removed entry.
    expect(dialog.textContent).toContain("This tab decides which voice model, line and voice speak on real-time calls. The engine, model and voice that read text aloud are set on the Read aloud tab.");
    expect(dialog.textContent).not.toContain("AI voice →");
    // The line cards show the real service/model for the active line and the published defaults for the standby one.
    const seedCard = q(dialog, '[data-live-track-cards="voice"] [data-live-track="seeduplex"]')!;
    const mossCard = q(dialog, '[data-live-track-cards="voice"] [data-live-track="moss"]')!;
    expect(seedCard.textContent).toContain("MengBot 聚合 · Seeduplex · doubao-seed-duplex-1.2.6.1");
    expect(seedCard.textContent).toContain("Current line");
    expect(q(seedCard, "[data-live-track-active]")?.getAttribute("data-live-track-active")).toBe("seeduplex");
    expect(mossCard.textContent).toContain("MengBot 聚合实时语音 · moss-vl-realtime-1.0");
    expect(mossCard.textContent).toContain("Standby");
    expect(q(mossCard, "[data-live-track-active]")).toBeNull();
    // Lines are not switched here; the copy points at AI settings.
    expect(dialog.textContent).toContain("Lines are switched in AI settings → Voice.");
    expect(q(seedCard, "button")).toBeNull();

    // Seeduplex track: exactly the official voices, no MOSS names, no UUIDs and no custom entry.
    expect(option(dialog, "data-live-voice-track", "seeduplex")?.getAttribute("aria-checked")).toBe("true");
    const seedOptions = [...dialog.querySelectorAll<HTMLElement>("[data-live-voice-option]")].map((el) => el.getAttribute("data-live-voice-option"));
    expect(seedOptions).toEqual([SEED_1, SEED_2, SEED_3]);
    const seedPicker = q(dialog, "[data-live-voice-picker]")!.textContent!;
    expect(seedPicker).not.toContain("暖暖");
    expect(seedPicker).not.toContain("沐沐");
    expect(seedPicker).not.toContain(MOSS_1);
    expect(seedPicker).not.toContain("Custom voice ID");
    expect(option(dialog, "data-call-role-voice", "__custom__")).toBeNull();
    expect(q(dialog, "[data-call-role-custom-voice]")).toBeNull();
    expect(option(dialog, "data-call-role-voice", SEED_1)?.getAttribute("aria-checked")).toBe("true");
    await click(option(dialog, "data-call-role-voice", SEED_3));
    expect(option(dialog, "data-call-role-voice", SEED_3)?.getAttribute("aria-checked")).toBe("true");
    expect(option(dialog, "data-call-role-voice", SEED_1)?.getAttribute("aria-checked")).toBe("false");
    expect(dialog.textContent).toContain("Only official 豆包 voices are listed here");

    // MOSS track: built-in relay voices, native moss-live-1.0 and the custom UUID entry; no Seeduplex voices.
    await click(option(dialog, "data-live-voice-track", "moss"));
    const mossOptions = [...dialog.querySelectorAll<HTMLElement>("[data-live-voice-option]")].map((el) => el.getAttribute("data-live-voice-option"));
    expect(mossOptions).toEqual([MOSS_1, MOSS_2, "moss-live-1.0", "__custom__"]);
    expect(mossOptions).not.toContain(SEED_1);
    expect(option(dialog, "data-live-voice-option", SEED_3)).toBeNull();
    expect(option(dialog, "data-call-role-voice", MOSS_1)?.getAttribute("aria-checked")).toBe("true");
    await click(option(dialog, "data-call-role-voice", MOSS_2));
    expect(option(dialog, "data-call-role-voice", MOSS_2)?.getAttribute("aria-checked")).toBe("true");
    expect(q(dialog, "[data-live-voice-rate-unsupported]")?.textContent).toBe("Changing the call speaking rate is not supported in this version.");
    expect(q(dialog, "[data-call-role-custom-voice]")).toBeNull();

    // Both tracks now hold their own choice, and the Seeduplex choice is still there when switching back.
    await click(option(dialog, "data-live-voice-track", "seeduplex"));
    expect(option(dialog, "data-call-role-voice", SEED_3)?.getAttribute("aria-checked")).toBe("true");
    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toEqual({ roles: { atlas: expectedRole } });
    expect(body.roles.atlas.tracks.moss.voice).toBe(MOSS_2);
    expect(body.roles.atlas.tracks.seeduplex.voice).toBe(SEED_3);
    expect(body.roles.atlas.voice).toBe(SEED_3);
  });
});

describe("Call settings dialog: Read aloud", () => {
  it("toggles automatic read-aloud through the bot patch and saves typed-call reading as its own Live field", async () => {
    const settings = live();
    const updatedLive = { ...settings, readTypedReplies: false };
    const fetchMock = respondWith(updatedLive);
    vi.stubGlobal("fetch", fetchMock);
    // A loaded read-aloud config lets the existing VoiceSettings component render inside the tab.
    const { dialog, dispatch, onClose } = await renderDialog(settings, { tts: { configured: false, provider: "elevenlabs" } });
    await click(tab(dialog, "read"));

    expect(dialog.textContent).toContain("This tab holds everything that turns text into speech: automatic read-aloud replies, reading typed text during calls, and the voice engine, model and voice used to read aloud. It does not change the voice that speaks to you on calls.");
    expect(dialog.textContent).not.toContain("AI voice →");
    const auto = q<HTMLButtonElement>(dialog, "[data-live-read-auto-replies]")!;
    expect(auto.getAttribute("aria-checked")).toBe("false");
    await click(auto);
    expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "atlas", patch: { speakReplies: true } });
    // The existing VoiceSettings component is embedded for the read-aloud voice and its extra options.
    const embedded = q(dialog, "[data-live-read-voice-settings]");
    expect(embedded).not.toBeNull();
    expect(embedded!.querySelectorAll('[role="switch"]').length).toBeGreaterThanOrEqual(2);
    expect(q(dialog, "[data-live-read-voice-unavailable]")).toBeNull();

    const typed = q<HTMLButtonElement>(dialog, "[data-live-read-typed-replies]")!;
    expect(typed.getAttribute("aria-checked")).toBe("true");
    await click(typed);
    expect(q(dialog, "[data-live-read-typed-replies]")?.getAttribute("aria-checked")).toBe("false");

    await click(q(dialog, "[data-call-role-save]"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // The embedded VoiceSettings hook may probe its own read-aloud state; only one call is the settings PATCH.
    const liveCalls = fetchMock.mock.calls.filter((call) => call[0] === "/api/live/settings");
    expect(liveCalls).toHaveLength(1);
    const [, init] = liveCalls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ readTypedReplies: false });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "configStatus", config: expect.objectContaining({ live: updatedLive }) });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("explains that read-aloud voice settings are still loading instead of drawing a dead picker or pointing at a removed page", async () => {
    const { dialog } = await renderDialog(live());
    await click(tab(dialog, "read"));
    expect(q(dialog, "[data-live-read-voice-settings]")).toBeNull();
    expect(q(dialog, "[data-live-read-voice-unavailable]")?.textContent).toContain("Read-aloud voice settings are not loaded yet. Reopen Call settings in a moment to set the read-aloud voice.");
    expect(dialog.textContent).not.toContain("AI voice");
    expect(q(dialog, "[data-live-read-auto-replies]")).not.toBeNull();
    expect(q(dialog, "[data-live-read-typed-replies]")).not.toBeNull();
  });
});
