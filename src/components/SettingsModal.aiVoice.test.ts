// @vitest-environment happy-dom
// Settings → AI → AI voice is back, but its content is the one Call settings surface: the real SettingsModal mounts the
// embedded LiveRoleDialog with four tabs, a top Bot picker and the same PATCH / updateBot save paths as the call bar.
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
const live = (patch: Partial<LiveSettings> = {}): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, activeVoice: activeSeed,
  roles: {
    atlas: { name: "小梦", tracks: { seeduplex: { voice: SEED_1 }, moss: { voice: MOSS_1 } }, memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: true } },
    luna: { name: "露娜", tracks: { seeduplex: { voice: SEED_2 }, moss: { voice: MOSS_2 } } },
  },
  ...patch,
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
// The other settings pages have their own suites; here only the AI voice page, the rail and the real Call settings matter.
for (const [path, name] of [
  ["./EnginesSettings", "EnginesSettings"], ["./RemoteComputerSection", "RemoteComputerSection"], ["./CompanionSection", "CompanionSection"],
  ["./ServerPairingCard", "ServerPairingCard"], ["./LocalComputerSection", "LocalComputerSection"], ["./CloudAccountSettings", "CloudAccountSettings"],
  ["./PeopleSection", "PeopleSection"], ["./ActivitySection", "ActivitySection"], ["./UsageSection", "UsageSection"], ["./ImportSettings", "ImportSettings"],
  ["./CustomDomainSettings", "CustomDomainSettings"], ["./LoginsSettings", "LoginsSettings"], ["./PlanUsage", "PlanUsageSummary"],
] as const) vi.doMock(path, async (importOriginal) => ({ ...await importOriginal<Record<string, unknown>>(), [name]: () => null }));

let host: HTMLDivElement;
let root: Root;
let SettingsModal: typeof import("./SettingsModal").SettingsModal;

beforeAll(() => {
  HTMLElement.prototype.checkVisibility ??= () => true;
});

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
  fixture.api.mockResolvedValue({});
  fixture.state = {
    ...initialState,
    appSettingsSection: fixture.section,
    instances: [],
    bots: [atlas, luna],
    selectedId: "atlas",
    config: { live: live(), tts: { configured: false, provider: "elevenlabs" }, features: { skillsLibrary: fixture.skillsLibrary, browser: false }, browserEngine: { kind: "bundled", installable: true }, composio: { mode: "self" } } as unknown as AppState["config"],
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
const embedded = () => dialog().querySelector<HTMLElement>("[data-call-role-dialog][data-call-role-embedded]");
const tab = (id: string) => embedded()!.querySelector<HTMLButtonElement>(`[data-call-role-tab="${id}"]`)!;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (element: Element | null | undefined) => {
  expect(element, "element to click").toBeTruthy();
  await act(async () => { (element as HTMLElement).click(); await tick(); });
};
const fill = async (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null, value: string) => {
  expect(element, "field to fill").toBeTruthy();
  await act(async () => {
    const proto = element!.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : element!.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element!.dispatchEvent(new Event(element!.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    await tick();
  });
};

describe("Settings → AI → AI voice keeps its entry and shows Call settings", () => {
  it("lists AI, AI voice and Skills in the Advanced AI group and renders AI voice inside the Settings dialog", () => {
    expect(aiRailButtons().map((button) => button.dataset.settingsSection)).toEqual(["ai", "aiVoice", "skills"]);
    expect(aiRailButtons().map((button) => button.textContent?.trim())).toEqual(["AI", "AI voice", "Skills"]);
    expect(aiRailButtons()[1]!.getAttribute("aria-current")).toBe("page");
    const picker = dialog().querySelector<HTMLSelectElement>('select[aria-label="Settings"]')!;
    expect([...picker.querySelectorAll('optgroup[label="AI"] option')].map((option) => option.getAttribute("value"))).toEqual(["ai", "aiVoice", "skills"]);
    // The metadata is back: AI group, AudioLines icon, localized label and its search words.
    expect(SECTIONS.find((entry) => entry.id === "aiVoice")).toMatchObject({ id: "aiVoice", group: "ai", labelKey: "settings.section.aiVoice", icon: AudioLines });
    expect(SECTIONS.find((entry) => entry.id === "aiVoice")!.keywords).toEqual(expect.arrayContaining(["ai voice", "tts", "语音配置", "朗读配置"]));
    expect(SECTIONS.filter((entry) => entry.group === "ai").map((entry) => entry.id)).toEqual(["ai", "aiVoice", "skills"]);
    expect(SIMPLE_PAGES.find((page) => page.id === "aiVoice")).toMatchObject({ id: "aiVoice", labelKey: "settings.section.aiVoice", icon: AudioLines, sections: ["aiVoice"] });
    const root = page();
    expect(root).not.toBeNull();
    expect(root!.tagName).toBe("DIV");
    expect(root!.closest('[role="dialog"]')).toBe(dialog());
    // No old standalone AI voice editor remains: the four-tab Call settings surface replaced it.
    expect(dialog().querySelector("[data-ai-voice-tab], [data-ai-voice-panel], [data-ai-voice-save]")).toBeNull();
  });

  it("renders the same Call settings four-tab surface inline: no overlay, no dialog role, no close button", () => {
    const panel = embedded()!;
    expect(panel).not.toBeNull();
    expect(panel.closest("[data-settings-sheet]")).not.toBeNull();
    expect(panel.className).not.toContain("fixed");
    expect(panel.querySelector('[role="dialog"]')).toBeNull();
    const surface = panel.querySelector<HTMLElement>("[data-call-role-surface]")!;
    expect(surface.getAttribute("role")).toBe("region");
    expect(surface.getAttribute("aria-label")).toBe("Call settings");
    expect(surface.getAttribute("aria-modal")).toBeNull();
    expect(surface.querySelector("[data-call-role-close]")).toBeNull();
    expect(surface.querySelector("h2")?.textContent).toBe("Call settings");
    expect(surface.textContent).toContain("Atlas · This bot only; text chat is not affected");
    expect([...panel.querySelectorAll("[data-call-role-tab]")].map((entry) => entry.getAttribute("data-call-role-tab"))).toEqual(["basic", "role", "voice", "read"]);
    expect([...panel.querySelectorAll("[data-call-role-tab]")].map((entry) => entry.textContent?.trim())).toEqual(["Basics", "Character", "Voice", "Read aloud"]);
    expect(tab("basic").getAttribute("aria-selected")).toBe("true");
    expect(panel.querySelector('[data-call-role-panel="basic"]')).not.toBeNull();
    expect(panel.querySelector("[data-live-sound-card]")).not.toBeNull();
    expect(panel.querySelector("[data-live-memory-card]")).not.toBeNull();
    expect(panel.querySelector("[data-live-permissions-card]")).not.toBeNull();
    expect(panel.querySelector("[data-call-role-save]")?.textContent).toBe("Save");
    expect(panel.querySelector("[data-live-audio-immediate]")).not.toBeNull();
  });

  it("makes all four tabs editable: Basics, Character, Voice and Read aloud use the live Call settings controls", async () => {
    // Basics: memory turns and the idle hang-up select are live.
    const fiveTurns = embedded()!.querySelector<HTMLButtonElement>('[data-live-memory-turns="5"]')!;
    await click(fiveTurns);
    expect(fiveTurns.getAttribute("aria-checked")).toBe("true");
    expect(embedded()!.querySelector<HTMLSelectElement>("[data-live-idle-minutes]")?.value).toBe("5");
    // Character: the stored role for this bot is in the form and accepts edits.
    await click(tab("role"));
    expect(embedded()!.querySelector('[data-call-role-panel="role"]')).not.toBeNull();
    expect(embedded()!.querySelector<HTMLInputElement>("[data-call-role-name]")?.value).toBe("小梦");
    await fill(embedded()!.querySelector<HTMLInputElement>("[data-call-role-name]"), "小梦二号");
    expect(embedded()!.querySelector("[data-call-role-preview-name]")?.textContent).toBe("小梦二号");
    // Voice: real Seeduplex line, this bot's saved voice selected, and another official voice can be picked.
    await click(tab("voice"));
    expect(embedded()!.querySelector('[data-call-role-panel="voice"]')).not.toBeNull();
    expect(embedded()!.querySelector("[data-live-voice-section]")).not.toBeNull();
    expect(embedded()!.querySelector(`[data-call-role-voice="${SEED_1}"]`)?.getAttribute("aria-checked")).toBe("true");
    await click(embedded()!.querySelector(`[data-call-role-voice="${SEED_3}"]`));
    expect(embedded()!.querySelector(`[data-call-role-voice="${SEED_3}"]`)?.getAttribute("aria-checked")).toBe("true");
    // Read aloud: the ordinary VoiceSettings component and the typed-call reading switch are inside the tab.
    await click(tab("read"));
    expect(embedded()!.querySelector('[data-call-role-panel="read"]')).not.toBeNull();
    expect(embedded()!.querySelector("[data-live-read-section]")).not.toBeNull();
    expect(embedded()!.querySelector("[data-live-read-voice-settings]")).not.toBeNull();
    const typed = embedded()!.querySelector<HTMLButtonElement>("[data-live-read-typed-replies]")!;
    expect(typed.getAttribute("aria-checked")).toBe("true");
    await click(typed);
    expect(typed.getAttribute("aria-checked")).toBe("false");
    expect(fixture.api.mock.calls.some((call) => call[0] === "/api/live/settings")).toBe(false);
  });

  it("defaults the Bot picker to the selected bot and rebinds the embedded Call settings when another bot is chosen", async () => {
    const picker = page()!.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!;
    expect(picker.value).toBe("atlas");
    expect([...picker.options].map((option) => option.textContent)).toEqual(["Atlas", "Luna"]);
    expect(page()!.getAttribute("data-ai-voice-bot-id")).toBe("atlas");
    await fill(picker, "luna");
    expect(page()!.getAttribute("data-ai-voice-bot-id")).toBe("luna");
    expect(page()!.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!.value).toBe("luna");
    expect(embedded()!.textContent).toContain("Luna · This bot only; text chat is not affected");
    expect([...embedded()!.querySelectorAll("[data-call-role-tab]")].map((entry) => entry.getAttribute("data-call-role-tab"))).toEqual(["basic", "role", "voice", "read"]);
    // The same Call settings now edit Luna's saved character, not Atlas'.
    await click(tab("role"));
    expect(embedded()!.querySelector<HTMLInputElement>("[data-call-role-name]")?.value).toBe("露娜");
  });

  it("saves embedded edits through the same PATCH /api/live/settings, stays open with a Saved status, and Cancel resets the draft", async () => {
    const updatedLive = live({ readTypedReplies: false });
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/live/settings" && init?.method === "PATCH") return { live: updatedLive };
      return {};
    });
    await click(tab("read"));
    const typed = embedded()!.querySelector<HTMLButtonElement>("[data-live-read-typed-replies]")!;
    await click(typed);
    expect(embedded()!.querySelector<HTMLButtonElement>("[data-live-read-typed-replies]")?.getAttribute("aria-checked")).toBe("false");
    await click(embedded()!.querySelector("[data-call-role-save]"));

    const patches = fixture.api.mock.calls.filter((call) => call[0] === "/api/live/settings");
    expect(patches).toHaveLength(1);
    const [, init] = patches[0] as [string, RequestInit];
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ readTypedReplies: false });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { ...(fixture.state.config as object), live: updatedLive } });
    // Unlike the modal, the embedded panel stays open in Settings and reports the save.
    expect(dialog()).not.toBeNull();
    expect(embedded()).not.toBeNull();
    expect(tab("read").getAttribute("aria-selected")).toBe("true");
    expect(embedded()!.querySelector("[data-call-role-saved]")?.textContent).toBe("Saved");

    // Cancel discards the session: the embedded surface remounts on its first tab without another request.
    const cancel = [...embedded()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Cancel");
    await click(cancel);
    expect(embedded()).not.toBeNull();
    expect(tab("basic").getAttribute("aria-selected")).toBe("true");
    expect(embedded()!.querySelector("[data-call-role-saved]")).toBeNull();
    expect(fixture.api.mock.calls.filter((call) => call[0] === "/api/live/settings")).toHaveLength(1);
  });

  it("is also the Simple-mode AI voice page and renders the same embedded four-tab Call settings", async () => {
    fixture.advanced = false;
    await act(async () => { root.render(createElement(SettingsModal)); await tick(); });
    expect(host.querySelector('[data-settings-look="simple"]')).not.toBeNull();
    expect(dialog().querySelector('[data-settings-page="aiVoice"]')?.getAttribute("aria-current")).toBe("page");
    expect(page()).not.toBeNull();
    expect(embedded()).not.toBeNull();
    expect(embedded()!.querySelector("[data-call-role-close]")).toBeNull();
    expect([...embedded()!.querySelectorAll("[data-call-role-tab]")].map((entry) => entry.getAttribute("data-call-role-tab"))).toEqual(["basic", "role", "voice", "read"]);
    expect(embedded()!.querySelector("[data-live-sound-card]")).not.toBeNull();
  });
});
