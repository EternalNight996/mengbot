// @vitest-environment happy-dom
// Settings → AI → AI voice renders the redesigned sectioned editor (overview + left nav + one current-line role/voice editor).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AudioLines } from "lucide-react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { resetSpeechRoutingCacheForTests } from "@/lib/speech-routing";
import { resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { initialState, type AppState, type Bot } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveActiveVoice, LiveSettings } from "../../shared/live-call-wire";
import { SIMPLE_PAGES, SECTIONS } from "./SettingsModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  section: "aiVoice" as AppState["appSettingsSection"],
  advanced: true,
  skillsLibrary: true,
  dispatch: vi.fn(),
  api: vi.fn(),
  state: {} as Record<string, unknown>,
}));

const bot = (id: string, name: string): Bot => ({
  id, threadId: "thread-" + id, name, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "opus-internal-7" },
});
const atlas = bot("atlas", "Atlas");
const luna = bot("luna", "Luna");
const MOSS_1 = domesticLiveProvider("mengbot")!.voices[0]!.id;
const MOSS_2 = domesticLiveProvider("mengbot")!.voices[1]!.id;
const SEED_1 = domesticLiveProvider("volcengine")!.voices[0]!.id;
const SEED_2 = domesticLiveProvider("volcengine")!.voices[1]!.id;
const SEED_3 = domesticLiveProvider("volcengine")!.voices[2]!.id;
const activeSeed: LiveActiveVoice = {
  track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: "doubao-seed-duplex-1.2.6.1",
  voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
};
const ACTION_MODELS = ["doubao-seed-2-2-turbo-261215", "doubao-seed-2-1-pro-260915", "doubao-seed-evolving", "doubao-seed-2-1-lite-260915", "qwen4-35b-a3b"];
const live = (patch: Partial<LiveSettings> = {}): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, activeVoice: activeSeed,
  allowCallActions: { atlas: true },
  actionBrain: { mode: "off", model: "doubao-seed-evolving", models: ACTION_MODELS.map((model) => ({ model, available: true, price: "官方定价" })) },
  roles: {
    atlas: { name: "小梦", tracks: { seeduplex: { voice: SEED_1 }, moss: { voice: MOSS_1 } }, memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: true } },
    luna: { name: "露娜", tracks: { seeduplex: { voice: SEED_2 }, moss: { voice: MOSS_2 } } },
  },
  ...patch,
} as unknown as LiveSettings);

const CATALOG = {
  origin: "aggregate",
  capabilities: {
    chat: [], image: [], video: [], judge: [],
    call: [
      { id: "mb:doubao-seed-duplex-1.2.6.1", model: "doubao-seed-duplex-1.2.6.1", label: "Doubao Seeduplex", provider: "MengBot 聚合", operation: "call", available: true, price: "按官方 tokens 计费" },
      { id: "mb:moss-vl-realtime-1.0", model: "moss-vl-realtime-1.0", label: "MOSS", provider: "MengBot 聚合", operation: "call", available: true, price: "¥0.25/分钟" },
      { id: "mb:doubao-seed-realtime-1.0", model: "doubao-seed-realtime-1.0", label: "Doubao SeedRealtime", provider: "MengBot 聚合", operation: "call", available: true, price: "¥0.40/分钟" },
      { id: "mb:qwen-audio-3.1-live", model: "qwen-audio-3.1-live", label: "Qwen-Audio-3.1-Live", provider: "MengBot 聚合", operation: "call", available: false, availabilityReason: "当前客户端尚不支持该实时线路协议（qwen-live）" },
    ],
    voice: {
      tts: [
        { id: "mb:doubao-seed-tts-3.0", model: "doubao-seed-tts-3.0", label: "doubao-seed-tts-3.0", provider: "MengBot 聚合", operation: "tts", available: true, price: "¥0.15/千字" },
        { id: "mb:minimax-speech-2.8-hd", model: "minimax-speech-2.8-hd", label: "minimax-speech-2.8-hd", provider: "MengBot 聚合", operation: "tts", available: true, price: "¥0.35/千字" },
        { id: "mb:minimax-speech-2.8-turbo", model: "minimax-speech-2.8-turbo", label: "minimax-speech-2.8-turbo", provider: "MengBot 聚合", operation: "tts", available: true, price: "¥0.20/千字" },
      ],
      asr: [
        { id: "mb:wand-asr-v1", model: "wand-asr-v1", label: "wand-asr-v1", provider: "MengBot 聚合", operation: "asr", available: true, price: "¥0.02/分钟" },
      ],
    },
  },
  recent: [],
};

const initialAi = () => ({
  takeover: false, forceTakeover: false, selfModelsEnabled: true, disabledModels: [], assigned: {}, disabled: [], advanced: {}, revision: 7,
  caps: {
    chat: { mode: "auto" }, image: { mode: "auto" }, video: { mode: "auto" }, judge: { mode: "auto" },
    call: { mode: "fixed", modelId: "mb:doubao-seed-duplex-1.2.6.1" },
    tts: { mode: "fixed", modelId: "mb:minimax-speech-2.8-turbo" }, asr: { mode: "auto" },
  },
});

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch, refreshInstances: vi.fn() }),
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ analyticsEnabled: () => false, setAnalyticsEnabled: vi.fn() }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => null }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: {} } }) }));
vi.mock("./SidebarProfileMenu", async (importOriginal) => ({ ...await importOriginal<typeof import("./SidebarProfileMenu")>(), useServerUpdateItem: () => null }));
for (const [path, name] of [
  ["./EnginesSettings", "EnginesSettings"], ["./RemoteComputerSection", "RemoteComputerSection"], ["./CompanionSection", "CompanionSection"],
  ["./ServerPairingCard", "ServerPairingCard"], ["./LocalComputerSection", "LocalComputerSection"], ["./CloudAccountSettings", "CloudAccountSettings"],
  ["./PeopleSection", "PeopleSection"], ["./ActivitySection", "ActivitySection"], ["./UsageSection", "UsageSection"], ["./ImportSettings", "ImportSettings"],
  ["./CustomDomainSettings", "CustomDomainSettings"], ["./LoginsSettings", "LoginsSettings"], ["./PlanUsage", "PlanUsageSummary"],
] as const) vi.doMock(path, async (importOriginal) => ({ ...await importOriginal<Record<string, unknown>>(), [name]: () => null }));

let host: HTMLDivElement;
let root: Root;
let SettingsModal: typeof import("./SettingsModal").SettingsModal;

beforeAll(() => { HTMLElement.prototype.checkVisibility ??= () => true; });

beforeEach(async () => {
  vi.clearAllMocks();
  resetSpeechRoutingCacheForTests();
  localStorage.clear();
  resetWorkspaceMembersForTests();
  setLocale("en");
  fixture.section = "aiVoice";
  fixture.advanced = true;
  fixture.skillsLibrary = true;
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => path === "/api/ai-models" ? CATALOG : {});
  fixture.state = {
    ...initialState,
    appSettingsSection: fixture.section,
    instances: [],
    bots: [atlas, luna],
    selectedId: "atlas",
    config: {
      live: live(), ai: initialAi(), tts: { configured: false, provider: "elevenlabs" }, transcribe: { model: "wand-asr-v1", ready: true },
      features: { skillsLibrary: fixture.skillsLibrary, browser: false }, browserEngine: { kind: "bundled", installable: true }, composio: { mode: "self" },
    } as unknown as AppState["config"],
    appSettingsCloudLink: 0,
    appSettingsPhonePairing: 0,
  };
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  (window as unknown as { ogb?: unknown }).ogb = { environments: {}, organization: {}, cloudAccount: {} };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  ({ SettingsModal } = await import("./SettingsModal"));
  await act(async () => { root.render(createElement(SettingsModal)); });
  await settle();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.unstubAllGlobals();
  resetSpeechRoutingCacheForTests();
  setLocale("en");
  localStorage.clear();
  resetWorkspaceMembersForTests();
});

const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')!;
const aiRailButtons = () => [...dialog().querySelectorAll<HTMLElement>('[data-settings-group="ai"] [data-settings-section]')];
const page = () => dialog().querySelector<HTMLElement>("[data-ai-voice-page]");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
async function settle() { await act(async () => { await tick(); await Promise.resolve(); await tick(); }); }
const click = async (element: Element | null | undefined) => {
  expect(element, "element to click").toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); await tick(); });
  await settle();
};
const fill = async (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null, value: string) => {
  expect(element, "field to fill").toBeTruthy();
  await act(async () => {
    const proto = element!.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : element!.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element!.dispatchEvent(new Event(element!.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    await tick();
  });
  await settle();
};
const nav = (id: string) => page()!.querySelector<HTMLButtonElement>(`[data-ai-voice-nav-item="${id}"]`);

describe("Settings → AI → AI voice redesigned page", () => {
  it("lists AI, AI voice and Skills in the Advanced AI group and renders the new sectioned page inside the Settings dialog", () => {
    expect(aiRailButtons().map((button) => button.dataset.settingsSection)).toEqual(["ai", "aiVoice", "skills"]);
    expect(aiRailButtons().map((button) => button.textContent?.trim())).toEqual(["AI", "AI voice", "Skills"]);
    expect(aiRailButtons()[1]!.getAttribute("aria-current")).toBe("page");
    expect(SECTIONS.find((entry) => entry.id === "aiVoice")).toMatchObject({ id: "aiVoice", group: "ai", labelKey: "settings.section.aiVoice", icon: AudioLines });
    expect(SIMPLE_PAGES.find((page) => page.id === "aiVoice")).toMatchObject({ id: "aiVoice", sections: ["aiVoice"] });
    const root = page()!;
    expect(root).not.toBeNull();
    expect(root.tagName).toBe("DIV");
    expect(root.closest('[role="dialog"]')).toBe(dialog());
    expect(root.getAttribute("data-ai-voice-bot-id")).toBe("atlas");
    expect([...root.querySelectorAll("[data-ai-voice-nav-item]")].map((entry) => entry.getAttribute("data-ai-voice-nav-item"))).toEqual(["overview", "line", "role", "desk", "speech", "adv"]);
    expect(root.querySelector('[data-ai-voice-section="overview"]')).not.toBeNull();
    // The old fixed four-tab surface is gone.
    expect(root.querySelector("[data-call-role-tab]")).toBeNull();
    expect(root.querySelector("[data-ai-voice-overview-card]")).not.toBeNull();
  });

  it("lists current call models dynamically and saves a line or automatic choice through PUT /api/config", async () => {
    await click(nav("line"));
    const lineCard = (id: string) => page()!.querySelector<HTMLElement>(`[data-ai-voice-line="${id}"]`);
    expect([...page()!.querySelectorAll("[data-ai-voice-line]")].map((entry) => entry.getAttribute("data-ai-voice-line"))).toEqual([
      "auto", "mb:doubao-seed-duplex-1.2.6.1", "mb:moss-vl-realtime-1.0", "mb:doubao-seed-realtime-1.0",
    ]);
    // SeedRealtime has its own card and capability tag instead of being hidden under a fixed track.
    expect(lineCard("mb:doubao-seed-realtime-1.0")!.textContent).toContain("摄像头/桌面画面");
    expect(page()!.querySelector('[data-ai-voice-line="mb:doubao-seed-realtime-1.0"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(page()!.querySelector('[data-ai-voice-line="mb:doubao-seed-duplex-1.2.6.1"]')!.getAttribute("aria-pressed")).toBe("true");
    // Unsupported protocols stay folded with their own reason.
    expect(page()!.querySelector('[data-ai-voice-line-unavailable="mb:qwen-audio-3.1-live"]')?.textContent).toContain("qwen-live");

    await click(lineCard("mb:doubao-seed-realtime-1.0"));
    let put = fixture.api.mock.calls.find((call) => call[0] === "/api/config" && (call[1] as RequestInit)?.method === "PUT");
    expect(put).toBeTruthy();
    let body = JSON.parse(String((put![1] as RequestInit).body));
    expect(body.ai.caps.call).toMatchObject({ mode: "fixed", modelId: "mb:doubao-seed-realtime-1.0" });
    expect(typeof body.ai.caps.call.updatedAt).toBe("number");
    expect(body.ai.revision).toBe(7);

    await click(lineCard("auto"));
    const puts = fixture.api.mock.calls.filter((call) => call[0] === "/api/config" && (call[1] as RequestInit)?.method === "PUT");
    body = JSON.parse(String((puts[puts.length - 1]![1] as RequestInit).body));
    expect(body.ai.caps.call).toEqual({ mode: "auto" });
  });

  it("separates desktop control: permission + action model cards are editable and saved through PATCH /api/live/settings", async () => {
    const updatedLive = live({ allowCallActions: { atlas: false }, actionBrain: { mode: "auto", model: "qwen4-35b-a3b", models: ACTION_MODELS.map((model) => ({ model, available: true, price: "官方定价" })) } } as unknown as Partial<LiveSettings>);
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/ai-models") return CATALOG;
      if (path === "/api/live/settings" && init?.method === "PATCH") return { live: updatedLive };
      return {};
    });
    await click(nav("desk"));
    expect([...page()!.querySelectorAll("[data-ai-voice-action]")].map((entry) => entry.getAttribute("data-ai-voice-action"))).toEqual(ACTION_MODELS);
    expect(page()!.querySelector('[data-ai-voice-action="qwen4-35b-a3b"]')!.textContent).toContain("兼容实验项");
    const allow = page()!.querySelector<HTMLButtonElement>("[data-ai-voice-allow-actions]")!;
    expect(allow.getAttribute("aria-checked")).toBe("true");
    await click(allow);
    expect(allow.getAttribute("aria-checked")).toBe("false");
    const enabled = page()!.querySelector<HTMLButtonElement>("[data-ai-voice-action-enabled]")!;
    expect(enabled.getAttribute("aria-checked")).toBe("false");
    await click(enabled);
    expect(enabled.getAttribute("aria-checked")).toBe("true");
    await click(page()!.querySelector('[data-ai-voice-action="qwen4-35b-a3b"]'));
    expect(page()!.querySelector('[data-ai-voice-action="qwen4-35b-a3b"]')!.getAttribute("aria-pressed")).toBe("true");
    await click(page()!.querySelector("[data-call-role-save]"));
    const patch = fixture.api.mock.calls.find((call) => call[0] === "/api/live/settings" && (call[1] as RequestInit)?.method === "PATCH");
    expect(patch).toBeTruthy();
    const body = JSON.parse(String((patch![1] as RequestInit).body));
    expect(body).toMatchObject({ actionBrainModel: "qwen4-35b-a3b", actionBrain: "auto", allowCallActions: { atlas: false } });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: expect.objectContaining({ live: updatedLive }) });
    expect(page()!.querySelector("[data-call-role-saved]")?.textContent).toContain("Saved");
  });

  it("edits role and voice for the current line only, and speech shows per-model TTS plus the single current ASR", async () => {
    await click(nav("role"));
    expect(page()!.querySelector("[data-live-role-section]")).not.toBeNull();
    expect(page()!.querySelector("[data-live-voice-section]")).not.toBeNull();
    // No fixed two-track cards or track switcher on the redesigned page.
    expect(page()!.querySelector("[data-live-voice-track]")).toBeNull();
    expect(page()!.querySelector("[data-live-voice-line-card]")).toBeNull();
    expect(page()!.textContent).toContain("Doubao Seeduplex");
    const name = page()!.querySelector<HTMLInputElement>("[data-call-role-name]")!;
    expect(name.value).toBe("小梦");
    await fill(name, "小梦二号");
    expect(page()!.querySelector("[data-call-role-preview-name]")?.textContent).toBe("小梦二号");
    expect(page()!.querySelector(`[data-call-role-voice="${SEED_1}"]`)?.getAttribute("aria-checked")).toBe("true");
    await click(page()!.querySelector(`[data-call-role-voice="${SEED_3}"]`));
    expect(page()!.querySelector(`[data-call-role-voice="${SEED_3}"]`)?.getAttribute("aria-checked")).toBe("true");

    await click(nav("speech"));
    expect([...page()!.querySelectorAll("[data-ai-voice-tts]")].map((entry) => entry.getAttribute("data-ai-voice-tts"))).toEqual([
      "auto", "mb:doubao-seed-tts-3.0", "mb:minimax-speech-2.8-hd", "mb:minimax-speech-2.8-turbo",
    ]);
    expect([...page()!.querySelectorAll("[data-ai-voice-asr]")].map((entry) => entry.getAttribute("data-ai-voice-asr"))).toEqual(["auto", "mb:wand-asr-v1"]);
    expect(page()!.textContent).not.toContain("volc.seedasr");
    expect(page()!.querySelector("[data-live-read-section]")).not.toBeNull();
    expect(page()!.querySelector("[data-live-read-voice-settings]")).not.toBeNull();
    const typed = page()!.querySelector<HTMLButtonElement>("[data-live-read-typed-replies]")!;
    expect(typed.getAttribute("aria-checked")).toBe("true");
    await click(typed);
    expect(typed.getAttribute("aria-checked")).toBe("false");

    // TTS and ASR cards save immediately through the same capability config as AI settings.
    await click(page()!.querySelector('[data-ai-voice-tts="mb:doubao-seed-tts-3.0"]'));
    await click(page()!.querySelector('[data-ai-voice-asr="mb:wand-asr-v1"]'));
    const puts = fixture.api.mock.calls.filter((call) => call[0] === "/api/config" && (call[1] as RequestInit)?.method === "PUT");
    expect(JSON.parse(String((puts[0]![1] as RequestInit).body)).ai.caps.tts).toMatchObject({ mode: "fixed", modelId: "mb:doubao-seed-tts-3.0" });
    expect(JSON.parse(String((puts[1]![1] as RequestInit).body)).ai.caps.asr).toMatchObject({ mode: "fixed", modelId: "mb:wand-asr-v1" });

    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/ai-models") return CATALOG;
      if (path === "/api/live/settings" && init?.method === "PATCH") return { live: live({ readTypedReplies: false }) };
      return {};
    });
    await click(page()!.querySelector("[data-call-role-save]"));
    const patch = fixture.api.mock.calls.find((call) => call[0] === "/api/live/settings" && (call[1] as RequestInit)?.method === "PATCH");
    const body = JSON.parse(String((patch![1] as RequestInit).body));
    expect(body.readTypedReplies).toBe(false);
    expect(body.roles.atlas.name).toBe("小梦二号");
    expect(body.roles.atlas.tracks.seeduplex.voice).toBe(SEED_3);
  });

  it("rebinds the editor when another bot is chosen and keeps the advanced controls", async () => {
    const picker = page()!.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!;
    expect(picker.value).toBe("atlas");
    expect([...picker.options].map((option) => option.textContent)).toEqual(["Atlas", "Luna"]);
    await fill(picker, "luna");
    expect(page()!.getAttribute("data-ai-voice-bot-id")).toBe("luna");
    await click(nav("role"));
    expect(page()!.querySelector<HTMLInputElement>("[data-call-role-name]")?.value).toBe("露娜");
    await click(nav("adv"));
    expect(page()!.querySelector("[data-live-basic-section]")).not.toBeNull();
    expect(page()!.querySelector("[data-live-permissions-card]")).toBeNull();
    expect(page()!.querySelector("[data-live-memory-card]")).not.toBeNull();
  });

  it("is also the Simple-mode AI voice page with the same redesigned surface", async () => {
    fixture.advanced = false;
    await act(async () => { root.render(createElement(SettingsModal)); await tick(); });
    await settle();
    expect(host.querySelector('[data-settings-look="simple"]')).not.toBeNull();
    expect(dialog().querySelector('[data-settings-page="aiVoice"]')?.getAttribute("aria-current")).toBe("page");
    expect(page()).not.toBeNull();
    expect([...page()!.querySelectorAll("[data-ai-voice-nav-item]")].map((entry) => entry.getAttribute("data-ai-voice-nav-item"))).toEqual(["overview", "line", "role", "desk", "speech", "adv"]);
    expect(page()!.querySelector("[data-ai-voice-overview-card]")).not.toBeNull();
  });
});
