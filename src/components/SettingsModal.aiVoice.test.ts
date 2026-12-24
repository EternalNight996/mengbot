// @vitest-environment happy-dom
// Settings → AI → AI voice: the real SettingsModal mounted in Advanced mode, rendering the embedded AiVoicePage.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { initialState, type AppState, type Bot } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveActiveVoice, LiveSettings } from "../../shared/live-call-wire";

const fixture = vi.hoisted(() => ({
  section: "aiVoice" as AppState["appSettingsSection"],
  advanced: true,
  skillsLibrary: true,
  dispatch: vi.fn(),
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
const activeSeed: LiveActiveVoice = {
  track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: "doubao-seed-duplex-1.2.6.1",
  voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
};
const live = (): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, activeVoice: activeSeed,
  roles: {
    atlas: { name: "小梦", tracks: { seeduplex: { voice: SEED_1 }, moss: { voice: MOSS_1 } }, memory: { historyTurns: 10, historyChars: 9000, includeLongTerm: false, rememberCall: true } },
    luna: { name: "露娜", tracks: { seeduplex: { voice: SEED_2 }, moss: { voice: MOSS_2 } } },
  },
});

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async () => ({})),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch, refreshInstances: vi.fn() }),
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ analyticsEnabled: () => false, setAnalyticsEnabled: vi.fn() }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => null }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: {} } }) }));
vi.mock("./SidebarProfileMenu", async (importOriginal) => ({ ...await importOriginal<typeof import("./SidebarProfileMenu")>(), useServerUpdateItem: () => null }));
// The other settings pages have their own suites; here only the AI voice page and the rail matter.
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
  localStorage.clear();
  resetWorkspaceMembersForTests();
  setLocale("en");
  fixture.section = "aiVoice";
  fixture.advanced = true;
  fixture.skillsLibrary = true;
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
  setLocale("en");
  localStorage.clear();
  resetWorkspaceMembersForTests();
});

const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')!;
const page = () => dialog().querySelector<HTMLElement>("[data-ai-voice-page]");
const aiRailButtons = () => [...dialog().querySelectorAll<HTMLElement>('[data-settings-group="ai"] [data-settings-section]')];

describe("Settings → AI → AI voice", () => {
  it("lists AI, AI voice, Skills in the Advanced AI group and renders AI voice embedded inside the dialog", () => {
    expect(aiRailButtons().map((button) => button.dataset.settingsSection)).toEqual(["ai", "aiVoice", "skills"]);
    expect(aiRailButtons().map((button) => button.textContent?.trim())).toEqual(["AI", "AI voice", "Skills"]);
    expect(aiRailButtons()[1]!.getAttribute("aria-current")).toBe("page");
    expect(aiRailButtons()[0]!.getAttribute("aria-current")).toBeNull();
    // The compact picker a narrow window shows carries the same order.
    const picker = dialog().querySelector<HTMLSelectElement>('select[aria-label="Settings"]')!;
    expect([...picker.querySelectorAll('optgroup[label="AI"] option')].map((option) => option.getAttribute("value"))).toEqual(["ai", "aiVoice", "skills"]);

    const embedded = page();
    expect(embedded).not.toBeNull();
    // Embedded: the root is a plain DIV inside the dialog, never a standalone MAIN page.
    expect(embedded!.tagName).toBe("DIV");
    expect(embedded!.closest('[role="dialog"]')).toBe(dialog());
    expect(dialog().querySelector("main[data-ai-voice-page]")).toBeNull();
    expect(embedded!.querySelector("main")).toBeNull();
    // Real controls: bot picker, two tabs, save button.
    expect(embedded!.getAttribute("data-ai-voice-bot-id")).toBe("atlas");
    const botSelect = embedded!.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!;
    expect(botSelect.value).toBe("atlas");
    expect([...botSelect.options].map((option) => option.textContent)).toEqual(["Atlas", "Luna"]);
    const tabs = [...embedded!.querySelectorAll<HTMLElement>("[data-ai-voice-tab]")];
    expect(tabs.map((tab) => tab.getAttribute("data-ai-voice-tab"))).toEqual(["voice", "read"]);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["Voice settings", "Read aloud"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("false");
    expect(embedded!.querySelector('[data-ai-voice-panel="voice"]')).not.toBeNull();
    expect(embedded!.querySelector('[data-ai-voice-panel="read"]')).toBeNull();
    expect(embedded!.querySelector<HTMLButtonElement>("[data-ai-voice-save]")?.disabled).toBe(true);
  });

  it("switches to Read aloud through the real tab control, staying embedded and showing the read-aloud settings", async () => {
    expect(page()!.querySelector('[data-ai-voice-panel="voice"]')).not.toBeNull();
    await act(async () => { page()!.querySelector<HTMLElement>('[data-ai-voice-tab="read"]')!.click(); });
    const embedded = page()!;
    expect(embedded.tagName).toBe("DIV");
    expect(embedded.closest('[role="dialog"]')).toBe(dialog());
    expect(embedded.querySelector('[data-ai-voice-tab="read"]')!.getAttribute("aria-selected")).toBe("true");
    expect(embedded.querySelector('[data-ai-voice-tab="voice"]')!.getAttribute("aria-selected")).toBe("false");
    expect(embedded.querySelector('[data-ai-voice-panel="read"]')).not.toBeNull();
    expect(embedded.querySelector('[data-ai-voice-panel="voice"]')).toBeNull();
    expect(embedded.querySelector("[data-live-read-voice-settings]")).not.toBeNull();
    expect(embedded.querySelector("[data-ai-voice-save]")).not.toBeNull();
    expect(dialog().querySelector("main[data-ai-voice-page]")).toBeNull();
  });

  it("keeps the embedded editor when another Bot is chosen from the real select", async () => {
    const select = page()!.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "luna");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const embedded = page()!;
    expect(embedded.tagName).toBe("DIV");
    expect(embedded.closest('[role="dialog"]')).toBe(dialog());
    expect(embedded.getAttribute("data-ai-voice-bot-id")).toBe("luna");
    expect(embedded.querySelector<HTMLSelectElement>("[data-ai-voice-bot]")!.value).toBe("luna");
    expect([...embedded.querySelectorAll("[data-ai-voice-tab]")].map((tab) => tab.getAttribute("data-ai-voice-tab"))).toEqual(["voice", "read"]);
    expect(dialog().querySelector("main[data-ai-voice-page]")).toBeNull();
  });

  it("opens the aiVoice section from the left rail through the existing settings action", async () => {
    const button = aiRailButtons()[1]!;
    await act(async () => { button.click(); });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "aiVoice" });
  });
});
