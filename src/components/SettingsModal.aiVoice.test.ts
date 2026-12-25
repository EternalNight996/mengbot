// @vitest-environment happy-dom
// Settings no longer has an AI voice page: call voice, read-aloud voice and ordinary chat speech settings live in
// Call settings (LiveRoleDialog). This suite mounts the real SettingsModal and checks the rail, the compact picker,
// the page lists and the legacy aiVoice landing.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { initialState, type AppState } from "@/state/store";
import { SIMPLE_PAGES, SECTIONS } from "./SettingsModal";

const fixture = vi.hoisted(() => ({
  section: "ai" as AppState["appSettingsSection"],
  advanced: true,
  skillsLibrary: true,
  dispatch: vi.fn(),
  state: {} as Record<string, unknown>,
}));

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
// The AI page and the other settings pages have their own suites; here only the rail, the picker and the landing matter.
vi.mock("./AiSettingsPage", () => ({ AiSettingsPage: () => createElement("div", { "data-ai-settings-stub": "" }) }));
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
  fixture.section = "ai";
  fixture.advanced = true;
  fixture.skillsLibrary = true;
  fixture.state = {
    ...initialState,
    appSettingsSection: fixture.section,
    instances: [],
    bots: [],
    config: { tts: { configured: false, provider: "elevenlabs" }, features: { skillsLibrary: fixture.skillsLibrary, browser: false }, browserEngine: { kind: "bundled", installable: true }, composio: { mode: "self" } } as unknown as AppState["config"],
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
const aiRailButtons = () => [...dialog().querySelectorAll<HTMLElement>('[data-settings-group="ai"] [data-settings-section]')];
const voiceMarkers = (scope: ParentNode) => scope.querySelector("[data-ai-voice-page], [data-ai-voice-bot], [data-ai-voice-tab], [data-ai-voice-panel], [data-ai-voice-save]");

describe("Settings has no AI voice entry", () => {
  it("lists only AI and Skills in the Advanced AI group and offers no AI voice section or simple page", () => {
    expect(aiRailButtons().map((button) => button.dataset.settingsSection)).toEqual(["ai", "skills"]);
    expect(aiRailButtons().map((button) => button.textContent?.trim())).toEqual(["AI", "Skills"]);
    expect(aiRailButtons()[0]!.getAttribute("aria-current")).toBe("page");
    // The compact picker a narrow window shows carries the same options.
    const picker = dialog().querySelector<HTMLSelectElement>('select[aria-label="Settings"]')!;
    expect([...picker.querySelectorAll('optgroup[label="AI"] option')].map((option) => option.getAttribute("value"))).toEqual(["ai", "skills"]);
    expect(dialog().querySelector('[data-settings-section="aiVoice"]')).toBeNull();
    expect(dialog().querySelector('[data-settings-block="aiVoice"]')).toBeNull();
    expect(voiceMarkers(dialog())).toBeNull();
    expect(dialog().textContent).not.toContain("AI voice");
    // The retired section is gone from both page tables; the AI page still answers searches for voice and calls.
    expect(SECTIONS.some((entry) => entry.id === "aiVoice")).toBe(false);
    expect(SECTIONS.filter((entry) => entry.group === "ai").map((entry) => entry.id)).toEqual(["ai", "skills"]);
    expect(SIMPLE_PAGES.some((page) => page.id === "aiVoice" || page.sections.includes("aiVoice"))).toBe(false);
    expect(SIMPLE_PAGES.find((page) => page.id === "ai")!.keywords).toEqual(expect.arrayContaining(["voice", "call"]));
  });

  it("lands a stale aiVoice request on the AI page without rendering any embedded voice editor", async () => {
    fixture.section = "aiVoice";
    await act(async () => { root.render(createElement(SettingsModal)); });
    expect(aiRailButtons().map((button) => button.dataset.settingsSection)).toEqual(["ai", "skills"]);
    expect(aiRailButtons()[0]!.getAttribute("aria-current")).toBe("page");
    expect(dialog().querySelector("[data-ai-settings-stub]")).not.toBeNull();
    expect(dialog().querySelector('[data-settings-section="aiVoice"]')).toBeNull();
    expect(dialog().querySelector('[data-settings-block="aiVoice"]')).toBeNull();
    expect(voiceMarkers(dialog())).toBeNull();
    expect(dialog().textContent).not.toContain("AI voice");
  });
});
