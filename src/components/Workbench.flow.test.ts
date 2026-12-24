// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  WorkbenchArtifactPage, WorkbenchPrefsSnapshot, WorkbenchProject, WorkbenchProjectSession, WorkbenchTaskCheck,
} from "@/lib/workbench-api";
import { isWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));

const host = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const api = {
    prefs: { status: "ready", enabled: {}, pending: {}, error: null } as WorkbenchPrefsSnapshot,
    load: vi.fn(() => Promise.resolve()),
    setEnabled: vi.fn(),
    launch: vi.fn(),
    check: vi.fn(),
    listProjects: vi.fn(),
    createProject: vi.fn(),
    renameProject: vi.fn(),
    deleteProject: vi.fn(),
    addSession: vi.fn(),
    removeSession: vi.fn(),
    listArtifacts: vi.fn(),
    snapshot: () => api.prefs,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setPrefs(next: WorkbenchPrefsSnapshot) {
      api.prefs = next;
      for (const listener of listeners) listener();
    },
  };
  return api;
});

vi.mock("@/lib/workbench-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workbench-api")>();
  return {
    ...actual,
    loadWorkbenchPrefs: host.load,
    setWorkbenchEnabled: host.setEnabled,
    launchWorkbenchTask: host.launch,
    checkWorkbenchTasks: host.check,
    listWorkbenchProjects: host.listProjects,
    createWorkbenchProject: host.createProject,
    renameWorkbenchProject: host.renameProject,
    deleteWorkbenchProject: host.deleteProject,
    addWorkbenchProjectSession: host.addSession,
    removeWorkbenchProjectSession: host.removeSession,
    listWorkbenchProjectArtifacts: host.listArtifacts,
    subscribeWorkbenchPrefs: host.subscribe,
    workbenchPrefsSnapshot: host.snapshot,
  };
});

const catalogHost = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  interface Snapshot { status: "idle" | "loading" | "ready" | "error"; entries: unknown[]; error: string | null; refreshing: boolean }
  const state = {
    snapshot: { status: "ready", entries: [], error: null, refreshing: false } as Snapshot,
    load: vi.fn((_force?: boolean) => Promise.resolve()),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => state.snapshot,
    setSnapshot(next: Snapshot) {
      state.snapshot = next;
      for (const listener of listeners) listener();
    },
  };
  return state;
});

vi.mock("@/lib/workbench-catalog", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useWorkbenchCatalog: () => useSyncExternalStore(catalogHost.subscribe, catalogHost.getSnapshot, catalogHost.getSnapshot),
    subscribeWorkbenchCatalog: catalogHost.subscribe,
    workbenchCatalogSnapshot: catalogHost.getSnapshot,
    loadWorkbenchCatalog: catalogHost.load,
  };
});

import { replaceComposerDraftText, currentDraftText } from "@/lib/drafts";
import { officialWorkbenchRegistry } from "@/lib/workbench-host";
import { WorkbenchPage } from "./WorkbenchPage";
import { WorkbenchSessionBar } from "./WorkbenchSessionBar";

/** The host's bundled catalog, exactly as `GET /api/workbenches` would list it. */
const BUILTIN_CATALOG = officialWorkbenchRegistry("en").list().map((manifest) => ({ manifest, origin: "builtin" as const, active: true as const }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHORT_VIDEO = "official-short-video";
const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mount(element: ReturnType<typeof createElement>): void {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  containers.push(container);
  roots.push(root);
  act(() => root.render(element));
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
}

function click(element: Element | null): void {
  expect(element, "control under test is rendered").not.toBeNull();
  act(() => {
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function prefs(overrides: Partial<WorkbenchPrefsSnapshot> = {}): WorkbenchPrefsSnapshot {
  return { status: "ready", enabled: { [SHORT_VIDEO]: true }, pending: {}, error: null, ...overrides };
}

const ALL_OK: Record<string, WorkbenchTaskCheck> = {
  script: { ok: true }, storyboard: { ok: true }, voiceover: { ok: true }, "shot-image": { ok: true }, "shot-video": { ok: true },
};

function setHome(botId = "flow-bot", threadId = "flow-thread"): void {
  fixture.state = {
    workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO },
    bots: [{ id: botId, threadId, tasks: [] }],
    deletingBots: {},
    selectedId: botId,
  };
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  catalogHost.load.mockClear();
  catalogHost.setSnapshot({ status: "ready", entries: BUILTIN_CATALOG, error: null, refreshing: false });
  host.load.mockClear();
  host.setEnabled.mockReset();
  host.launch.mockReset();
  host.check.mockReset().mockResolvedValue(ALL_OK);
  host.listProjects.mockReset().mockResolvedValue([]);
  host.createProject.mockReset();
  host.renameProject.mockReset();
  host.deleteProject.mockReset().mockResolvedValue(undefined);
  host.addSession.mockReset();
  host.removeSession.mockReset();
  host.listArtifacts.mockReset().mockResolvedValue({ artifacts: [], hasMore: false, nextCursor: null });
  host.setPrefs(prefs());
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const container of containers.splice(0)) container.remove();
  document.body.innerHTML = "";
});

describe("workbench home starts real host-bound conversations", () => {
  it("shows the official task groups and enables only cards the host preflight says can start", async () => {
    setHome();
    host.check.mockResolvedValue({
      ...ALL_OK,
      "shot-image": { ok: false, code: "tools_unavailable", missing: ["mcp:agents:generate_image"] },
    });
    mount(createElement(WorkbenchPage));
    await flush();
    expect(host.check).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot" });
    expect(document.querySelectorAll("[data-workbench-group]").length).toBe(2);
    expect(document.querySelectorAll("[data-workbench-task]").length).toBe(5);
    expect(document.querySelectorAll("[data-workbench-capabilities] > div > div").length).toBe(5);
    expect(document.querySelectorAll("[data-workbench-experts] > div > div").length).toBe(3);
    expect(document.querySelector("[data-workbench-boundary]")?.textContent ?? "").toContain("not a complete sandbox");
    expect(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!.disabled).toBe(false);
    const image = document.querySelector<HTMLButtonElement>('[data-workbench-task="shot-image"]')!;
    expect(image.disabled).toBe(true);
    // The disabled card states the host's real reason instead of failing silently on click.
    expect(image.querySelector("[data-workbench-blocked-reason]")?.textContent ?? "").toContain("generate_image");
    click(image);
    expect(host.launch).not.toHaveBeenCalled();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("launches through the host once, ignores a second click while in flight, then opens the returned bound thread", async () => {
    setHome();
    localStorage.clear();
    resetWorkspaceMembersForTests();
    let release!: (value: unknown) => void;
    host.launch.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    mount(createElement(WorkbenchPage));
    await flush();
    const card = document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!;
    click(card);
    expect(host.launch).toHaveBeenCalledTimes(1);
    expect(host.launch).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, taskId: "script", botId: "flow-bot" });
    // All cards are disabled while the host is opening the conversation; a second click does nothing.
    expect(card.disabled).toBe(true);
    expect(card.getAttribute("aria-busy")).toBe("true");
    click(card);
    expect(host.launch).toHaveBeenCalledTimes(1);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    // Launching is not confirmed yet, so the workbench is not optimistically joined either.
    expect(isWorkspaceMember(SHORT_VIDEO)).toBe(false);

    await act(async () => { release({ botId: "flow-bot", threadId: "bound-thread", task: { threadId: "bound-thread" } }); });
    await flush();
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "bound-thread" });
    // The host-confirmed launch joins the workbench to the workspace list (the real store keeps the switcher on it).
    expect(isWorkspaceMember(SHORT_VIDEO)).toBe(true);
    localStorage.clear();
    resetWorkspaceMembersForTests();
  });

  it("shows a host refusal visibly and never pretends the task opened", async () => {
    setHome();
    const { ApiError } = await import("@/state/api");
    host.launch.mockRejectedValueOnce(new ApiError("refused", 409, { code: "engine_unsupported", engine: "copilotAgent" }));
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector('[data-workbench-task="script"]'));
    await flush();
    expect(fixture.dispatch).not.toHaveBeenCalled();
    const alert = document.querySelector("[data-workbench-launch-error]");
    expect(alert?.textContent ?? "").toContain("copilotAgent");
    // The host is asked again after a refusal so the cards reflect the current truth.
    expect(host.check.mock.calls.length).toBeGreaterThan(1);
  });

  it("keeps every card disabled and explains why while the workbench is switched off on the host", async () => {
    setHome();
    host.setPrefs(prefs({ enabled: { [SHORT_VIDEO]: false } }));
    host.check.mockResolvedValue(Object.fromEntries(Object.keys(ALL_OK).map((id) => [id, { ok: false, code: "workbench_disabled" }])));
    mount(createElement(WorkbenchPage));
    await flush();
    expect(document.querySelector("[data-workbench-disabled-notice]")).not.toBeNull();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-workbench-task]")];
    expect(buttons).toHaveLength(5);
    expect(buttons.every((button) => button.disabled)).toBe(true);
    expect(document.querySelector('[data-workbench-blocked-reason="script"]')?.textContent ?? "").toContain("turned off");
    click(buttons[0]!);
    expect(host.launch).not.toHaveBeenCalled();
  });

  it("refuses to start on an unsupported engine and names the engine on every card", async () => {
    setHome();
    host.check.mockResolvedValue(Object.fromEntries(Object.keys(ALL_OK).map((id) => [id, { ok: false, code: "engine_unsupported", engine: "dshGui" }])));
    mount(createElement(WorkbenchPage));
    await flush();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-workbench-task]")];
    expect(buttons.every((button) => button.disabled)).toBe(true);
    expect(document.querySelector('[data-workbench-blocked-reason="script"]')?.textContent ?? "").toContain("dshGui");
  });

  it("is honest while preferences cannot be loaded: no switch works and no card starts", async () => {
    setHome();
    host.setPrefs({ status: "error", enabled: {}, pending: {}, error: "offline" });
    mount(createElement(WorkbenchPage));
    await flush();
    // Without host switches the preflight is not trusted and nothing starts.
    expect(host.check).not.toHaveBeenCalled();
    expect(document.querySelector("[data-workbench-prefs-error]")?.textContent ?? "").toContain("Couldn't load the workbench switches");
    expect([...document.querySelectorAll<HTMLButtonElement>("[data-workbench-task]")].every((button) => button.disabled)).toBe(true);
    host.load.mockClear();
    click(document.querySelector("[data-workbench-prefs-retry]"));
    expect(host.load).toHaveBeenCalledWith(true);
  });
});

describe("workbench gallery switches come from the host", () => {
  const setGallery = (): void => { fixture.state = { workbenchFocus: { view: "gallery" }, bots: [], deletingBots: {}, selectedId: "" }; };

  it("persists a toggle through the host, disables the switch while saving and shows the host's new value", async () => {
    setGallery();
    let release!: () => void;
    host.setEnabled.mockImplementation(async (id: string, enabled: boolean) => {
      host.setPrefs(prefs({ enabled: { [id]: enabled } }));
    });
    const deferred = new Promise<void>((resolve) => { release = () => resolve(); });
    host.setEnabled.mockImplementationOnce(async (id: string, enabled: boolean) => {
      await deferred;
      host.setPrefs(prefs({ enabled: { [id]: enabled } }));
    });
    mount(createElement(WorkbenchPage));
    await flush();
    const toggle = document.querySelector<HTMLButtonElement>(`[data-workbench-toggle="${SHORT_VIDEO}"]`)!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(`[data-workbench-enabled-state="${SHORT_VIDEO}"]`)?.textContent).toBe("Enabled");
    click(toggle);
    expect(host.setEnabled).toHaveBeenCalledTimes(1);
    expect(host.setEnabled).toHaveBeenCalledWith(SHORT_VIDEO, false);
    // Still checked: nothing moves until the host has saved.
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(toggle.disabled).toBe(true);
    click(toggle);
    expect(host.setEnabled).toHaveBeenCalledTimes(1);
    await act(async () => { release(); });
    await flush();
    expect(document.querySelector<HTMLButtonElement>(`[data-workbench-toggle="${SHORT_VIDEO}"]`)!.getAttribute("aria-checked")).toBe("false");
    expect(document.querySelector(`[data-workbench-enabled-state="${SHORT_VIDEO}"]`)?.textContent).toBe("Disabled");
  });

  it("shows a failed save and keeps the previous host value instead of flipping the switch", async () => {
    setGallery();
    host.setEnabled.mockRejectedValueOnce(new Error("disk full"));
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector(`[data-workbench-toggle="${SHORT_VIDEO}"]`));
    await flush();
    expect(document.querySelector(`[data-workbench-toggle-error="${SHORT_VIDEO}"]`)?.textContent ?? "").toContain("disk full");
    const toggle = document.querySelector<HTMLButtonElement>(`[data-workbench-toggle="${SHORT_VIDEO}"]`)!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(`[data-workbench-enabled-state="${SHORT_VIDEO}"]`)?.textContent).toBe("Enabled");
  });

  it("offers a retry when the host switches could not be loaded", async () => {
    setGallery();
    host.setPrefs({ status: "error", enabled: {}, pending: {}, error: "offline" });
    mount(createElement(WorkbenchPage));
    await flush();
    expect(document.querySelector("[data-workbench-prefs-error]")).not.toBeNull();
    const toggle = document.querySelector<HTMLButtonElement>(`[data-workbench-toggle="${SHORT_VIDEO}"]`)!;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(document.querySelector(`[data-workbench-enabled-state="${SHORT_VIDEO}"]`)?.textContent).toBe("Unavailable");
    host.load.mockClear();
    click(document.querySelector("[data-workbench-prefs-retry]"));
    expect(host.load).toHaveBeenCalledWith(true);
  });
});

describe("workbench session bar reads the server binding, not the draft", () => {
  const binding = {
    schemaVersion: 1 as const,
    workbenchId: SHORT_VIDEO,
    workbenchVersion: "1.0.0",
    taskId: "shot-image",
    taskTitle: "Generate one shot image",
    role: { id: "storyboard-artist", name: "Storyboard artist", title: "Shot planning", instructions: "Host guidance" },
    tools: ["mcp:agents:generate_image"],
    boundAt: 1_700_000_000_000,
  };

  it("shows the host-written role, task and enforced policy with no close control", () => {
    fixture.state = {
      bots: [{ id: "bot-1", threadId: "bound-thread", tasks: [{ threadId: "bound-thread", workbench: binding }] }],
    };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-1", threadId: "bound-thread" } }));
    const bar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar).not.toBeNull();
    expect(bar!.getAttribute("data-workbench-bound")).toBe("host");
    expect(bar!.textContent).toContain("Role: Storyboard artist");
    expect(bar!.textContent).toContain("Task: Generate one shot image");
    expect(bar!.textContent).toContain("Tools: generate_image");
    expect(bar!.textContent).toContain("Host-enforced");
    expect(bar!.textContent).toContain("can't be closed from the browser");
    // The policy cannot be dismissed from the browser: there is no button at all.
    expect(bar!.querySelectorAll("button")).toHaveLength(0);
  });

  it("does not appear for an ordinary conversation even if its draft contains a workbench-looking comment", () => {
    fixture.state = { bots: [{ id: "bot-2", threadId: "plain-thread", tasks: [{ threadId: "plain-thread" }] }] };
    const draftId = "bot:bot-2:plain-thread";
    expect(replaceComposerDraftText(draftId, '<!-- mengbot-workbench {"workbenchId":"official-short-video","taskId":"script"} -->\nhi')).toBe(true);
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-2", threadId: "plain-thread" } }));
    expect(document.querySelector("[data-workbench-session]")).toBeNull();
    // Typing the marker changed nothing about drafts; it is plain text only.
    expect(currentDraftText(draftId)).toContain("mengbot-workbench");
  });

  it("follows the pending thread the store is switching to", () => {
    fixture.state = {
      bots: [{ id: "bot-3", threadId: "main-thread", switchingTo: "bound-thread", tasks: [
        { threadId: "main-thread" },
        { threadId: "bound-thread", workbench: { ...binding, tools: [], role: undefined } },
      ] }],
    };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-3", threadId: "main-thread" } }));
    const bar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toContain("No tools needed");
    expect(bar!.textContent).not.toContain("Role:");
  });

  it("shows the built-in name only for a binding whose frozen version matches the confirmed active catalog", () => {
    fixture.state = { bots: [{ id: "bot-1", threadId: "bound-thread", tasks: [{ threadId: "bound-thread", workbench: binding }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-1", threadId: "bound-thread" } }));
    const bar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar?.getAttribute("data-workbench-session-name")).toBe("Short video studio");
    expect(bar?.textContent).toContain("Workbench · Short video studio");
    // A ready catalog already answers; no extra host read is needed.
    expect(catalogHost.load).not.toHaveBeenCalled();
  });

  it("names a market-only workbench from the active catalog and keeps its frozen task, role and tools", () => {
    const podcast = { ...officialWorkbenchRegistry("en").list()[0]!, id: "official-podcast", name: "Podcast studio", version: "2.0.0" };
    catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: podcast, origin: "market", active: true, digest: "d", rawSha256: "e".repeat(64) }], error: null, refreshing: false });
    fixture.state = { bots: [{ id: "bot-4", threadId: "bound-thread", tasks: [{ threadId: "bound-thread", workbench: {
      ...binding, workbenchId: "official-podcast", workbenchVersion: "2.0.0", taskId: "episode-outline", taskTitle: "Outline an episode",
      role: { id: "producer", name: "Producer", title: "Show runner", instructions: "Host guidance" }, tools: [],
    } }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-4", threadId: "bound-thread" } }));
    const bar = document.querySelector('[data-workbench-session="official-podcast"]');
    expect(bar?.getAttribute("data-workbench-session-name")).toBe("Podcast studio");
    expect(bar?.textContent).toContain("Workbench · Podcast studio");
    expect(bar?.textContent).not.toContain("official-podcast");
    expect(bar?.textContent).toContain("Role: Producer");
    expect(bar?.textContent).toContain("Task: Outline an episode");
    expect(bar?.textContent).toContain("No tools needed");
  });

  it("uses the neutral label for an old binding after an upgrade, never the old bundled name or the new name", () => {
    const builtin = officialWorkbenchRegistry("en").list()[0]!;
    const upgraded = { ...builtin, version: "2.0.0", name: "Short video studio 2" };
    catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: upgraded, origin: "market", active: true, digest: "d", rawSha256: "e".repeat(64) }], error: null, refreshing: false });
    fixture.state = { bots: [{ id: "bot-5", threadId: "old-thread", tasks: [{ threadId: "old-thread", workbench: binding }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-5", threadId: "old-thread" } }));
    const bar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar?.getAttribute("data-workbench-session-name")).toBe("");
    expect(bar?.querySelector("span")?.textContent).toBe("Workbench");
    expect(bar?.textContent).not.toContain("Short video studio");
    expect(bar?.textContent).not.toContain("official-short-video");
    // The conversation still shows exactly the frozen binding it was created with.
    expect(bar?.textContent).toContain("Task: Generate one shot image");
    expect(bar?.textContent).toContain("Role: Storyboard artist");
    expect(bar?.textContent).toContain("Tools: generate_image");
  });

  it("names a new binding after an upgrade and returns to neutral for a binding left on the rolled-back version", () => {
    const builtin = officialWorkbenchRegistry("en").list()[0]!;
    const upgraded = { ...builtin, version: "2.0.0", name: "Short video studio 2" };
    const newBinding = { ...binding, workbenchVersion: "2.0.0", taskTitle: "Write a viral script", role: { id: "director", name: "Director", title: "Story lead", instructions: "v2 guidance" }, tools: [] };
    catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: upgraded, origin: "market", active: true, digest: "d", rawSha256: "e".repeat(64) }], error: null, refreshing: false });
    fixture.state = { bots: [{ id: "bot-6", threadId: "new-thread", tasks: [{ threadId: "new-thread", workbench: newBinding }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-6", threadId: "new-thread" } }));
    const upgradedBar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(upgradedBar?.getAttribute("data-workbench-session-name")).toBe("Short video studio 2");
    expect(upgradedBar?.textContent).toContain("Workbench · Short video studio 2");
    expect(upgradedBar?.textContent).toContain("Task: Write a viral script");

    // Roll back: the catalog reports the bundled 1.0.0 again; the v2 binding is no longer active.
    act(() => catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: builtin, origin: "builtin", active: true }], error: null, refreshing: false }));
    expect(upgradedBar?.getAttribute("data-workbench-session-name")).toBe("");
    expect(upgradedBar?.textContent).not.toContain("Short video studio");
    expect(upgradedBar?.textContent).toContain("Task: Write a viral script");
    expect(upgradedBar?.textContent).toContain("Role: Director");
  });

  it("does not take a name from a loading, refreshing or failed catalog", () => {
    const builtin = officialWorkbenchRegistry("en").list()[0]!;
    const upgraded = { ...builtin, version: "2.0.0", name: "Short video studio 2" };
    catalogHost.setSnapshot({ status: "error", entries: [{ manifest: builtin, origin: "builtin", active: true }], error: "offline", refreshing: false });
    fixture.state = { bots: [{ id: "bot-7", threadId: "thread-1", tasks: [{ threadId: "thread-1", workbench: binding }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-7", threadId: "thread-1" } }));
    const bar = () => document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar()?.getAttribute("data-workbench-session-name")).toBe("");
    // A refresh in flight may already be answering for another active version: still neutral.
    act(() => catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: builtin, origin: "builtin", active: true }], error: null, refreshing: true }));
    expect(bar()?.getAttribute("data-workbench-session-name")).toBe("");
    // Only a confirmed ready answer names the version it lists.
    act(() => catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: builtin, origin: "builtin", active: true }], error: null, refreshing: false }));
    expect(bar()?.getAttribute("data-workbench-session-name")).toBe("Short video studio");
    // Upgrade: the old binding is neutral again, not the old built-in name and not the new name.
    act(() => catalogHost.setSnapshot({ status: "ready", entries: [{ manifest: upgraded, origin: "market", active: true, digest: "d" }], error: null, refreshing: false }));
    expect(bar()?.getAttribute("data-workbench-session-name")).toBe("");
    expect(bar()?.textContent).not.toContain("Short video studio");
  });

  it("asks the host for the catalog once for a bound conversation without one, and never for an ordinary one", () => {
    catalogHost.setSnapshot({ status: "idle", entries: [], error: null, refreshing: false });
    fixture.state = { bots: [{ id: "bot-8", threadId: "bound-8", tasks: [{ threadId: "bound-8", workbench: binding }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-8", threadId: "bound-8" } }));
    expect(catalogHost.load).toHaveBeenCalledTimes(1);
    expect(catalogHost.load).toHaveBeenCalledWith();
    expect(document.querySelector('[data-workbench-session="official-short-video"]')?.getAttribute("data-workbench-session-name")).toBe("");

    catalogHost.load.mockClear();
    fixture.state = { bots: [{ id: "bot-9", threadId: "plain-9", tasks: [{ threadId: "plain-9" }] }] };
    mount(createElement(WorkbenchSessionBar, { bot: { id: "bot-9", threadId: "plain-9" } }));
    expect(catalogHost.load).not.toHaveBeenCalled();
    // Only the first (bound) conversation has a bar; the ordinary one added none.
    expect(document.querySelectorAll("[data-workbench-session]")).toHaveLength(1);
  });
});

function project(overrides: Partial<WorkbenchProject> = {}): WorkbenchProject {
  return {
    id: "prj_launch0001", workbenchId: SHORT_VIDEO, name: "Autumn launch", createdAt: 1_700_000_000_000, updatedAt: 1_700_000_100_000,
    sessions: [], ...overrides,
  };
}

function projectSession(overrides: Partial<WorkbenchProjectSession> = {}): WorkbenchProjectSession {
  return {
    botId: "flow-bot", threadId: "thread-work", addedAt: 1_700_000_050_000, botName: "Muse",
    title: "Write a short video script", taskTitle: "Write a short video script", roleName: "Director",
    busy: false, activity: "idle", ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function typeInto(input: HTMLInputElement | HTMLSelectElement, value: string): void {
  const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

function submit(form: HTMLFormElement | null): void {
  expect(form, "form under test is rendered").not.toBeNull();
  act(() => { form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}

function homeWithTasks(tasks: Array<Record<string, unknown>>, botOverrides: Record<string, unknown> = {}): void {
  fixture.state = {
    workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO },
    bots: [{ id: "flow-bot", name: "Muse", threadId: "flow-thread", busy: false, activity: "idle", tasks, ...botOverrides }],
    deletingBots: {}, selectedId: "flow-bot",
  };
}

describe("workbench projects use only real host records", () => {
  it("loads projects, distinguishes loading from empty, and shows real counts and update time", async () => {
    setHome();
    const pending = deferred<WorkbenchProject[]>();
    host.listProjects.mockReturnValueOnce(pending.promise);
    mount(createElement(WorkbenchPage));
    await flush();
    expect(host.listProjects).toHaveBeenCalledWith(SHORT_VIDEO);
    expect(document.querySelector("[data-workbench-projects-loading]")).not.toBeNull();
    expect(document.querySelector("[data-workbench-projects-empty]")).toBeNull();
    await act(async () => { pending.resolve([project({ sessions: [projectSession()] })]) });
    await flush();
    const card = document.querySelector('[data-workbench-project="prj_launch0001"]');
    expect(card?.textContent ?? "").toContain("Autumn launch");
    expect(card?.textContent ?? "").toContain("1 bound conversations");
    expect(card?.textContent ?? "").toContain("Updated");
    expect(document.querySelector("[data-workbench-projects-loading]")).toBeNull();
    // No project is selected until the person opens one, so ordinary launches stay project-less.
    expect(document.querySelector("[data-workbench-project-detail]")).toBeNull();
  });

  it("shows a controlled project-load error and an honest empty state only after a successful empty answer", async () => {
    setHome();
    host.listProjects.mockResolvedValueOnce([]);
    mount(createElement(WorkbenchPage));
    await flush();
    expect(document.querySelector("[data-workbench-projects-empty]")).not.toBeNull();
    expect(document.querySelector("[data-workbench-projects-error]")).toBeNull();

    for (const root of roots.splice(0)) act(() => root.unmount());
    for (const container of containers.splice(0)) container.remove();
    host.listProjects.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([project()]);
    mount(createElement(WorkbenchPage));
    await flush();
    expect(document.querySelector("[data-workbench-projects-error]")?.textContent ?? "").toContain("Couldn't complete the project request");
    expect(document.querySelector("[data-workbench-projects-empty]")).toBeNull();
    expect(document.querySelector("[data-workbench-project]")).toBeNull();
    click(document.querySelector("[data-workbench-projects-retry]"));
    await flush();
    expect(host.listProjects).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-workbench-project="prj_launch0001"]')).not.toBeNull();
    expect(document.querySelector("[data-workbench-projects-error]")).toBeNull();
  });

  it("creates a project through the host, waits for the saved answer, and never adds one optimistically on failure", async () => {
    setHome();
    const pending = deferred<WorkbenchProject>();
    host.createProject.mockReturnValueOnce(pending.promise);
    mount(createElement(WorkbenchPage));
    await flush();
    typeInto(document.querySelector<HTMLInputElement>("[data-workbench-project-name-input]")!, "  Winter cut  ");
    submit(document.querySelector<HTMLFormElement>("[data-workbench-project-create-form]"));
    expect(host.createProject).toHaveBeenCalledTimes(1);
    expect(host.createProject).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, name: "Winter cut" });
    expect(document.querySelector("[data-workbench-project]")).toBeNull();
    expect(document.querySelector<HTMLButtonElement>("[data-workbench-project-create]")!.disabled).toBe(true);
    // A second submit while saving does nothing.
    submit(document.querySelector<HTMLFormElement>("[data-workbench-project-create-form]"));
    expect(host.createProject).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve(project({ id: "prj_winter0001", name: "Winter cut" })) });
    await flush();
    expect(document.querySelector('[data-workbench-project="prj_winter0001"]')?.textContent ?? "").toContain("Winter cut");
    expect(document.querySelector("[data-workbench-project-detail] h3")?.textContent).toBe("Winter cut");
    expect(document.querySelector<HTMLInputElement>("[data-workbench-project-name-input]")!.value).toBe("");

    const { ApiError } = await import("@/state/api");
    host.createProject.mockRejectedValueOnce(new ApiError("limit", 409, { code: "project_limit" }));
    typeInto(document.querySelector<HTMLInputElement>("[data-workbench-project-name-input]")!, "Too many");
    submit(document.querySelector<HTMLFormElement>("[data-workbench-project-create-form]"));
    await flush();
    expect(document.querySelectorAll("[data-workbench-project]")).toHaveLength(1);
    expect(document.querySelector("[data-workbench-project-action-error]")?.textContent ?? "").toContain("maximum of 50 projects");
    expect(document.querySelectorAll("[data-workbench-project]")[0]!.textContent).toContain("Winter cut");
  });

  it("shows real role, title and runtime-derived status, opens the bound thread and removes only membership", async () => {
    host.listProjects.mockResolvedValue([project({ sessions: [
      projectSession({ threadId: "thread-work", title: "Snapshot title", busy: false, activity: "idle", roleName: "Director" }),
      projectSession({ threadId: "thread-wait", title: "Needs approval", roleName: "Storyboard artist", activity: "waiting-on-you" }),
      projectSession({ threadId: "thread-idle", title: "Idle notes", roleName: null }),
    ] })]);
    const extraBinding = {
      schemaVersion: 1, workbenchId: SHORT_VIDEO, workbenchVersion: "1.0.0", taskId: "storyboard", taskTitle: "Break it into a storyboard",
      role: { id: "storyboardArtist", name: "Storyboard artist", title: "Shot planning", instructions: "Host guidance" }, tools: [], boundAt: 1,
    };
    homeWithTasks([
      { threadId: "thread-work", title: "Live working title", busy: true, activity: "working", updatedAt: 10, workbench: { ...extraBinding, role: { ...extraBinding.role, name: "Director" } } },
      { threadId: "thread-wait", title: "Needs approval", busy: false, activity: "waiting-on-you", updatedAt: 9 },
      { threadId: "thread-idle", title: "Idle notes", busy: false, activity: "idle", updatedAt: 8 },
      { threadId: "thread-extra", title: "Fresh storyboard", busy: false, activity: "idle", updatedAt: 7, workbench: extraBinding },
    ]);
    const updated = project({ sessions: [
      projectSession({ threadId: "thread-work", title: "Live working title", busy: true, activity: "working" }),
      projectSession({ threadId: "thread-wait", title: "Needs approval", roleName: "Storyboard artist", activity: "waiting-on-you" }),
      projectSession({ threadId: "thread-extra", title: "Fresh storyboard", roleName: "Storyboard artist" }),
    ] });
    host.removeSession.mockResolvedValueOnce(updated);
    host.addSession.mockResolvedValueOnce(project({ sessions: [...updated.sessions, projectSession({ threadId: "thread-idle", title: "Idle notes" })] }));
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector('[data-workbench-project="prj_launch0001"] [data-workbench-project-open]'));
    await flush();
    const detail = document.querySelector('[data-workbench-project-detail="prj_launch0001"]');
    expect(detail).not.toBeNull();
    const work = detail!.querySelector('[data-workbench-project-session="thread-work"]')!;
    expect(work.textContent).toContain("Live working title");
    expect(work.querySelector("[data-workbench-session-role]")?.textContent).toBe("Role: Director");
    expect(work.querySelector("[data-workbench-session-status]")?.getAttribute("data-workbench-session-status")).toBe("working");
    expect(work.querySelector("[data-workbench-session-status]")?.textContent).toBe("Working");
    expect(detail!.querySelector('[data-workbench-project-session="thread-wait"] [data-workbench-session-status]')?.getAttribute("data-workbench-session-status")).toBe("waiting");
    expect(detail!.querySelector('[data-workbench-project-session="thread-idle"] [data-workbench-session-status]')?.getAttribute("data-workbench-session-status")).toBe("idle");
    expect(detail!.querySelector('[data-workbench-project-session="thread-idle"] [data-workbench-session-role]')?.textContent).toBe("No specialist role");
    // No fake progress percentages or invented stages.
    expect(detail!.textContent ?? "").not.toMatch(/\d+\s*%/);

    click(work.querySelector("[data-workbench-open-session]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-work" });

    // Adding an existing bound conversation from this workbench uses the host answer.
    typeInto(detail!.querySelector<HTMLSelectElement>("[data-workbench-project-add-session-select]")!, "flow-bot:thread-extra");
    click(detail!.querySelector("[data-workbench-project-add-session-button]"));
    await flush();
    expect(host.addSession).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001", botId: "flow-bot", threadId: "thread-extra" });
    expect(detail!.querySelector('[data-workbench-project-session="thread-extra"]')?.textContent ?? "").toContain("Fresh storyboard");

    click(detail!.querySelector('[data-workbench-project-session="thread-idle"] [data-workbench-remove-session]'));
    await flush();
    expect(host.removeSession).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001", botId: "flow-bot", threadId: "thread-idle" });
    expect(document.querySelector('[data-workbench-project-session="thread-idle"]')).toBeNull();
    // The underlying real task is untouched by removing it from organization only.
    expect((fixture.state.bots as Array<{ tasks: Array<{ threadId: string }> }>)[0]!.tasks.some((task) => task.threadId === "thread-idle")).toBe(true);
  });

  it("renames and deletes only after host success, keeps data on failure, and states that conversations are retained", async () => {
    setHome();
    host.listProjects.mockResolvedValue([project({ sessions: [projectSession()] })]);
    const { ApiError } = await import("@/state/api");
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    click(document.querySelector("[data-workbench-project-rename]"));
    const input = document.querySelector<HTMLInputElement>("[data-workbench-project-rename-input]")!;
    expect(input.value).toBe("Autumn launch");
    typeInto(input, "Winter launch");
    const renamePending = deferred<WorkbenchProject>();
    host.renameProject.mockReturnValueOnce(renamePending.promise);
    submit(document.querySelector("[data-workbench-project-rename-form]"));
    expect(host.renameProject).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001", name: "Winter launch" });
    // Still the old host value while saving.
    expect(document.querySelector("[data-workbench-project]")?.textContent ?? "").toContain("Autumn launch");
    await act(async () => { renamePending.resolve(project({ name: "Winter launch", updatedAt: 1_700_000_200_000 })) });
    await flush();
    expect(document.querySelector("[data-workbench-project]")?.textContent ?? "").toContain("Winter launch");
    expect(document.querySelector("[data-workbench-project-detail] h3")?.textContent).toBe("Winter launch");

    // A failed rename keeps the saved name and surfaces the refusal; it never adopts the draft.
    click(document.querySelector("[data-workbench-project-rename]"));
    typeInto(document.querySelector<HTMLInputElement>("[data-workbench-project-rename-input]")!, "Draft only");
    host.renameProject.mockRejectedValueOnce(new ApiError("bad", 400, { code: "project_name_invalid" }));
    submit(document.querySelector("[data-workbench-project-rename-form]"));
    await flush();
    expect(document.querySelector("[data-workbench-project]")?.textContent ?? "").toContain("Winter launch");
    expect(document.querySelector("[data-workbench-project-action-error]")?.textContent ?? "").toContain("1 to 80 characters");
    click(document.querySelector("[data-workbench-project-rename-form] button[type=button]"));

    click(document.querySelector("[data-workbench-project-delete]"));
    const confirm = document.querySelector("[data-workbench-project-delete-confirm]");
    expect(confirm?.textContent ?? "").toContain("removes only the project organization record");
    expect(confirm?.textContent ?? "").toContain("stay exactly as they are");
    expect(confirm?.textContent ?? "").toContain("never deletes conversations");
    host.deleteProject.mockRejectedValueOnce(new ApiError("write", 500, { code: "projects_write_failed" }));
    click(confirm!.querySelector("[data-workbench-project-delete-confirm-button]"));
    await flush();
    expect(host.deleteProject).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001" });
    expect(document.querySelector('[data-workbench-project="prj_launch0001"]')).not.toBeNull();
    expect(document.querySelector("[data-workbench-project-action-error]")?.textContent ?? "").toContain("couldn't save the project book");
    host.deleteProject.mockResolvedValueOnce(undefined);
    click(document.querySelector("[data-workbench-project-delete-confirm-button]"));
    await flush();
    expect(document.querySelector('[data-workbench-project="prj_launch0001"]')).toBeNull();
    expect(document.querySelector("[data-workbench-project-detail]")).toBeNull();
    expect(document.querySelector("[data-workbench-projects-empty]")).not.toBeNull();
  });

  it("launches a quick task into the selected project, clears project context on request, and never pretends a failed launch opened", async () => {
    setHome();
    const selected = project({ sessions: [projectSession()] });
    host.listProjects.mockResolvedValue([selected]);
    const pending = deferred<unknown>();
    host.launch.mockReturnValueOnce(pending.promise);
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    expect(document.querySelector("[data-workbench-launch-project]")?.textContent ?? "").toContain("Autumn launch");
    // Preflight for a selected project uses the same target project authority as launch.
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot", projectId: "prj_launch0001" });
    const card = document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!;
    click(card);
    expect(host.launch).toHaveBeenCalledTimes(1);
    expect(host.launch).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, taskId: "script", botId: "flow-bot", projectId: "prj_launch0001" });
    expect(card.disabled).toBe(true);
    await act(async () => { pending.resolve({ botId: "flow-bot", threadId: "thread-bound-project", projectId: "prj_launch0001", task: { threadId: "thread-bound-project" } }) });
    await flush();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-bound-project" });

    // Refuse a host refusal or write failure: no navigation, visible error, preflight and projects refreshed.
    fixture.dispatch.mockReset();
    const { ApiError } = await import("@/state/api");
    host.launch.mockRejectedValueOnce(new ApiError("attach", 500, { code: "project_attach_failed", rollback: "complete" }));
    click(document.querySelector<HTMLButtonElement>('[data-workbench-task="storyboard"]')!);
    await flush();
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(document.querySelector("[data-workbench-launch-error]")?.textContent ?? "").toContain("rolled back");
    expect(host.check.mock.calls.length).toBeGreaterThan(1);
    expect(host.listProjects.mock.calls.length).toBeGreaterThan(1);

    // Clearing the context returns to the compatible project-less launch body.
    click(document.querySelector("[data-workbench-launch-project-clear]"));
    await flush();
    expect(document.querySelector("[data-workbench-launch-project]")).toBeNull();
    host.launch.mockResolvedValueOnce({ botId: "flow-bot", threadId: "thread-plain", task: { threadId: "thread-plain" } });
    click(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!);
    await flush();
    const last = host.launch.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(last).toEqual({ workbenchId: SHORT_VIDEO, taskId: "script", botId: "flow-bot" });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-plain" });
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot" });
  });

  it("keeps a selected project across an active-version update and clears it only when the refreshed project book no longer has it", async () => {
    setHome();
    const selected = project({ sessions: [projectSession()] });
    host.listProjects.mockResolvedValue([selected]);
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    expect(document.querySelector("[data-workbench-launch-project]")?.textContent ?? "").toContain("Autumn launch");
    // Preflight ran once without a project and again for the project now selected.
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot", projectId: "prj_launch0001" });
    const callsAfterSelection = host.check.mock.calls.length;

    // The host activates an upgraded release: the catalog snapshot changes for the same workbench id.
    const builtin = officialWorkbenchRegistry("en").list()[0]!;
    const upgraded = { ...builtin, version: "2.0.0", name: "Short video studio 2" };
    act(() => catalogHost.setSnapshot({
      status: "ready", error: null, refreshing: false,
      entries: [{ manifest: upgraded, origin: "market", active: true, digest: "d", rawSha256: "e".repeat(64) }],
    }));
    await flush();
    // The home was remounted for v2 (fresh version line and preflight), but the project choice survived.
    expect(document.body.textContent ?? "").toContain("Short video studio 2");
    expect(document.body.textContent ?? "").toContain("Version 2.0.0");
    expect(document.querySelector("[data-workbench-launch-project]")?.textContent ?? "").toContain("Autumn launch");
    // Remounting for v2 ran a fresh preflight once the project book answered, and it carried the kept selection.
    expect(host.check.mock.calls.length).toBeGreaterThan(callsAfterSelection);
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot", projectId: "prj_launch0001" });
    host.launch.mockResolvedValueOnce({ botId: "flow-bot", threadId: "thread-upgraded", projectId: "prj_launch0001", task: { threadId: "thread-upgraded" } });
    click(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]'));
    await flush();
    expect(host.launch).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, taskId: "script", botId: "flow-bot", projectId: "prj_launch0001" });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-upgraded" });

    // Later the host reports that the project no longer exists: the kept choice is cleared, not reused.
    host.listProjects.mockResolvedValue([]);
    const { ApiError } = await import("@/state/api");
    host.launch.mockRejectedValueOnce(new ApiError("attach", 500, { code: "project_attach_failed", rollback: "complete" }));
    click(document.querySelector<HTMLButtonElement>('[data-workbench-task="storyboard"]'));
    await flush();
    expect(document.querySelector("[data-workbench-launch-project]")).toBeNull();
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot" });
  });

  const IMAGE_ARTIFACT = {
    id: "thread-work:m1:0", messageId: "m1", threadId: "thread-work", botId: "flow-bot", at: 1_700_000_300_000,
    kind: "image" as const, origin: "generated" as const, mime: "image/png", displayName: "generated-scene.png",
    attachmentName: "generated-scene.png", model: "image-model-1", modelLabel: "Image One", source: "mb" as const,
  };
  const VIDEO_ARTIFACT = {
    id: "thread-work:m2:0", messageId: "m2", threadId: "thread-work", botId: "flow-bot", at: 1_700_000_200_000,
    kind: "video" as const, origin: "generated" as const, mime: "video/mp4", displayName: "generated-clip.mp4",
    attachmentName: "generated-clip-abc.mp4", model: "video-model-1", source: "own" as const,
  };
  const VOICE_ARTIFACT = {
    id: "thread-work:m3:0", messageId: "m3", threadId: "thread-work", botId: "flow-bot", at: 1_700_000_100_000,
    kind: "audio" as const, origin: "voice" as const, mime: "audio/mpeg", displayName: "voice-note-abc.mp3",
    attachmentName: "voice-note-abc.mp3", text: "Approved narration.",
  };
  const OTHER_ARTIFACT = {
    id: "thread-work:m4:0", messageId: "m4", threadId: "thread-work", botId: "flow-bot", at: 1_700_000_050_000,
    kind: "other" as const, origin: "other" as const, mime: "application/pdf", displayName: "report.pdf", attachmentName: "report-abc.pdf",
  };

  it("renders only host-returned completed media, labels generated vs voice, excludes other attachments, opens source, and pages with the cursor", async () => {
    setHome();
    host.listProjects.mockResolvedValue([project({ sessions: [projectSession()] })]);
    const first = deferred<WorkbenchArtifactPage>();
    host.listArtifacts.mockReturnValueOnce(first.promise).mockResolvedValueOnce({
      artifacts: [{ ...IMAGE_ARTIFACT, id: "thread-work:m0:0", messageId: "m0", at: 1_700_000_000_000, attachmentName: "older-scene.png", displayName: "older-scene.png" }],
      hasMore: false, nextCursor: null,
    });
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    expect(host.listArtifacts).toHaveBeenCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001", limit: 12 });
    expect(document.querySelector("[data-workbench-artifacts-loading]")).not.toBeNull();
    expect(document.querySelector("[data-workbench-artifacts-empty]")).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(0);
    await act(async () => { first.resolve({ artifacts: [IMAGE_ARTIFACT, VIDEO_ARTIFACT, VOICE_ARTIFACT, OTHER_ARTIFACT], hasMore: true, nextCursor: "cursor-page-2" }) });
    await flush();
    expect(document.querySelector("[data-workbench-artifacts-loading]")).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(3);
    const image = document.querySelector(`[data-workbench-artifact="${IMAGE_ARTIFACT.id}"]`)!;
    expect(image.getAttribute("data-artifact-kind")).toBe("image");
    expect(image.getAttribute("data-artifact-origin")).toBe("generated");
    expect(image.textContent).toContain("Generated image");
    expect(image.textContent).toContain("Image One");
    expect(image.querySelector("img")?.getAttribute("src")).toBe("/api/attachments/generated-scene.png");
    const video = document.querySelector(`[data-workbench-artifact="${VIDEO_ARTIFACT.id}"]`)!;
    expect(video.textContent).toContain("Generated clip");
    expect(video.textContent).toContain("video-model-1");
    expect(video.querySelector("[data-workbench-artifact-preview]")).not.toBeNull();
    const voice = document.querySelector(`[data-workbench-artifact="${VOICE_ARTIFACT.id}"]`)!;
    expect(voice.textContent).toContain("Voice note");
    expect(voice.textContent).toContain("Approved narration.");
    expect(document.querySelector(`[data-workbench-artifact="${OTHER_ARTIFACT.id}"]`)).toBeNull();
    expect(document.querySelector("[data-workbench-artifacts-other]")?.textContent ?? "").toContain("1 other attachment");
    // No absolute host path ever enters the DOM.
    expect(document.querySelector("[data-workbench-artifacts]")!.innerHTML).not.toContain("DATA_DIR");
    expect(document.querySelector("[data-workbench-artifacts]")!.innerHTML).not.toContain("C:\\");

    click(video.querySelector("[data-workbench-artifact-open]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-work" });
    click(document.querySelector("[data-workbench-artifacts-more]"));
    await flush();
    expect(host.listArtifacts).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, projectId: "prj_launch0001", limit: 12, before: "cursor-page-2" });
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(4);
    expect(document.querySelector("[data-workbench-artifacts-more]")).toBeNull();
  });

  it("shows artifact loading errors with retry, an honest empty gallery while a task runs, and refreshes after live store updates", async () => {
    homeWithTasks([{ threadId: "thread-work", title: "Working on a shot", busy: true, activity: "working", updatedAt: 1 }]);
    host.listProjects.mockResolvedValue([project({ sessions: [projectSession({ busy: true, activity: "working" })] })]);
    const { ApiError } = await import("@/state/api");
    host.listArtifacts.mockReset()
      .mockRejectedValueOnce(new ApiError("corrupt", 500, { code: "projects_corrupt" }))
      .mockResolvedValueOnce({ artifacts: [], hasMore: false, nextCursor: null })
      .mockResolvedValueOnce({ artifacts: [IMAGE_ARTIFACT], hasMore: false, nextCursor: null });
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    expect(document.querySelector("[data-workbench-artifacts-error]")?.textContent ?? "").toContain("project book is unreadable");
    expect(document.querySelector("[data-workbench-artifacts-empty]")).toBeNull();
    click(document.querySelector("[data-workbench-artifacts-retry]"));
    await flush();
    // The task is still working, but only completed host media exists: no synthetic progress card.
    expect(document.querySelector('[data-workbench-project-session="thread-work"] [data-workbench-session-status]')?.textContent).toBe("Working");
    expect(document.querySelector("[data-workbench-artifacts-empty]")).not.toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(0);
    expect(document.querySelector("[data-workbench-artifacts-empty]")?.textContent ?? "").toContain("no placeholder");

    // Streaming updates only `updatedAt`: neither busy/activity nor title changed, so the gallery is
    // not refetched on every SSE token chunk.
    homeWithTasks([{ threadId: "thread-work", title: "Working on a shot", busy: true, activity: "working", updatedAt: 99 }]);
    await act(async () => {
      roots.at(-1)!.render(createElement(WorkbenchPage));
    });
    await flush();
    expect(host.listArtifacts).toHaveBeenCalledTimes(2);

    // SSE/store update: task completion changes busy/activity/updatedAt; artifacts reload from the host.
    homeWithTasks([{ threadId: "thread-work", title: "Working on a shot", busy: false, activity: "idle", updatedAt: 2 }]);
    await act(async () => {
      roots.at(-1)!.render(createElement(WorkbenchPage));
    });
    await flush();
    expect(host.listArtifacts).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(1);
    expect(document.querySelector('[data-workbench-project-session="thread-work"] [data-workbench-session-status]')?.textContent).toBe("Idle");
  });

  it("discards a late load-more response from project A after switching to project B, and B's own cursor still pages", async () => {
    setHome();
    const projectA = project({ id: "prj_race_a000", name: "Project A", sessions: [projectSession({ threadId: "thread-a" })] });
    const projectB = project({ id: "prj_race_b000", name: "Project B", sessions: [projectSession({ threadId: "thread-b", title: "B conversation" })] });
    host.listProjects.mockResolvedValue([projectA, projectB]);
    const oldMore = deferred<WorkbenchArtifactPage>();
    const artifactAFirst = { ...IMAGE_ARTIFACT, id: "a-first", threadId: "thread-a", messageId: "a-m1", attachmentName: "a-first.png", displayName: "a-first.png" };
    const artifactALate = { ...IMAGE_ARTIFACT, id: "a-old-more", threadId: "thread-a", messageId: "a-m2", attachmentName: "a-old-more.png", displayName: "a-old-more.png" };
    const artifactBFirst = { ...VIDEO_ARTIFACT, id: "b-first", threadId: "thread-b", messageId: "b-m1", attachmentName: "b-first.mp4", displayName: "b-first.mp4" };
    const artifactBMore = { ...IMAGE_ARTIFACT, id: "b-more", threadId: "thread-b", messageId: "b-m2", attachmentName: "b-more.png", displayName: "b-more.png" };
    host.listArtifacts.mockImplementation((input: { projectId?: string; before?: string }) => {
      if (input.projectId === projectA.id && !input.before) return Promise.resolve({ artifacts: [artifactAFirst], hasMore: true, nextCursor: "cursor-a-1" });
      if (input.projectId === projectA.id && input.before === "cursor-a-1") return oldMore.promise;
      if (input.projectId === projectB.id && !input.before) return Promise.resolve({ artifacts: [artifactBFirst], hasMore: true, nextCursor: "cursor-b-1" });
      if (input.projectId === projectB.id && input.before === "cursor-b-1") return Promise.resolve({ artifacts: [artifactBMore], hasMore: false, nextCursor: null });
      return Promise.reject(new Error(`unexpected artifact request ${JSON.stringify(input)}`));
    });
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector(`[data-workbench-project="${projectA.id}"] [data-workbench-project-open]`));
    await flush();
    expect(document.querySelector(`[data-workbench-artifact="${artifactAFirst.id}"]`)).not.toBeNull();
    click(document.querySelector("[data-workbench-artifacts-more]"));
    expect(host.listArtifacts).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, projectId: projectA.id, limit: 12, before: "cursor-a-1" });
    expect(document.querySelector<HTMLButtonElement>("[data-workbench-artifacts-more]")?.disabled).toBe(true);

    // Switch to B while A's older page is still in flight; B's first page arrives independently.
    click(document.querySelector(`[data-workbench-project="${projectB.id}"] [data-workbench-project-open]`));
    await flush();
    expect(document.querySelector(`[data-workbench-project-detail="${projectB.id}"]`)).not.toBeNull();
    expect(document.querySelector(`[data-workbench-artifact="${artifactBFirst.id}"]`)).not.toBeNull();
    expect(document.querySelector(`[data-workbench-artifact="${artifactAFirst.id}"]`)).toBeNull();

    // A resolves late: neither its artifact nor its cursor may touch B's mounted gallery.
    await act(async () => { oldMore.resolve({ artifacts: [artifactALate], hasMore: true, nextCursor: "cursor-a-stale" }); });
    await flush();
    expect(document.querySelector(`[data-workbench-artifact="${artifactALate.id}"]`)).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(1);
    expect(document.querySelector(`[data-workbench-artifact="${artifactBFirst.id}"]`)).not.toBeNull();
    const more = document.querySelector<HTMLButtonElement>("[data-workbench-artifacts-more]");
    expect(more?.disabled).toBe(false);

    // B's original cursor is intact and pages normally.
    click(more);
    await flush();
    expect(host.listArtifacts).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, projectId: projectB.id, limit: 12, before: "cursor-b-1" });
    expect(document.querySelector(`[data-workbench-artifact="${artifactBMore.id}"]`)).not.toBeNull();
    expect(document.querySelector(`[data-workbench-artifact="${artifactALate.id}"]`)).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(2);
  });

  it("discards a late load-more response from before a same-project refresh, keeping only refreshed media and its own cursor", async () => {
    setHome();
    const projectA = project({ sessions: [projectSession({ threadId: "thread-work" })] });
    host.listProjects.mockResolvedValue([projectA]);
    const staleMore = deferred<WorkbenchArtifactPage>();
    const refreshedFirst = { ...IMAGE_ARTIFACT, id: "refreshed-first", messageId: "new-m1", attachmentName: "refreshed-first.png", displayName: "refreshed-first.png" };
    const refreshedMore = { ...IMAGE_ARTIFACT, id: "refreshed-more", messageId: "new-m2", attachmentName: "refreshed-more.png", displayName: "refreshed-more.png" };
    const staleMoreArtifact = { ...IMAGE_ARTIFACT, id: "stale-more", messageId: "old-m2", attachmentName: "stale-more.png", displayName: "stale-more.png" };
    let initial = true;
    host.listArtifacts.mockImplementation((input: { before?: string }) => {
      if (!input.before && initial) {
        initial = false;
        return Promise.resolve({ artifacts: [IMAGE_ARTIFACT], hasMore: true, nextCursor: "cursor-before-refresh" });
      }
      if (input.before === "cursor-before-refresh") return staleMore.promise;
      if (!input.before) return Promise.resolve({ artifacts: [refreshedFirst], hasMore: true, nextCursor: "cursor-after-refresh" });
      if (input.before === "cursor-after-refresh") return Promise.resolve({ artifacts: [refreshedMore], hasMore: false, nextCursor: null });
      return Promise.reject(new Error(`unexpected artifact request ${JSON.stringify(input)}`));
    });
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    click(document.querySelector("[data-workbench-artifacts-more]"));
    expect(host.listArtifacts).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, projectId: projectA.id, limit: 12, before: "cursor-before-refresh" });

    // Same project, live store completion changes refreshKey while the older page is pending.
    homeWithTasks([{ threadId: "thread-work", title: "Completed title", busy: false, activity: "idle", updatedAt: 2 }]);
    await act(async () => { roots.at(-1)!.render(createElement(WorkbenchPage)); });
    await flush();
    expect(document.querySelector(`[data-workbench-artifact="${refreshedFirst.id}"]`)).not.toBeNull();
    expect(document.querySelector(`[data-workbench-artifact="${IMAGE_ARTIFACT.id}"]`)).toBeNull();
    expect(document.querySelector<HTMLButtonElement>("[data-workbench-artifacts-more]")?.disabled).toBe(false);

    // The pre-refresh page resolves late and is discarded, including its cursor.
    await act(async () => { staleMore.resolve({ artifacts: [staleMoreArtifact], hasMore: true, nextCursor: "cursor-before-refresh-stale" }); });
    await flush();
    expect(document.querySelector(`[data-workbench-artifact="${staleMoreArtifact.id}"]`)).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(1);
    click(document.querySelector("[data-workbench-artifacts-more]"));
    await flush();
    expect(host.listArtifacts).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, projectId: projectA.id, limit: 12, before: "cursor-after-refresh" });
    expect(document.querySelector(`[data-workbench-artifact="${refreshedMore.id}"]`)).not.toBeNull();
    expect(document.querySelector(`[data-workbench-artifact="${staleMoreArtifact.id}"]`)).toBeNull();
    expect(document.querySelectorAll("[data-workbench-artifact]")).toHaveLength(2);
  });

  it("treats the host rollback field as authoritative for project launch failures", async () => {
    setHome();
    host.listProjects.mockResolvedValue([project({ sessions: [projectSession()] })]);
    const { ApiError } = await import("@/state/api");
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    const cases = [
      { rollback: "complete", includes: ["rolled back", "not left behind"], excludes: ["still exists"] },
      { rollback: "failed", includes: ["still exists", "not added to the project"], excludes: ["was rolled back"] },
      { rollback: "not_needed", includes: ["left unchanged", "not moved"], excludes: ["rolled back"] },
    ] as const;
    for (const testCase of cases) {
      fixture.dispatch.mockReset();
      host.launch.mockRejectedValueOnce(new ApiError("attach", 500, { code: "project_attach_failed", rollback: testCase.rollback }));
      click(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!);
      await flush();
      expect(fixture.dispatch, testCase.rollback).not.toHaveBeenCalled();
      const message = document.querySelector("[data-workbench-launch-error]")?.textContent ?? "";
      for (const expected of testCase.includes) expect(message, `${testCase.rollback}: ${expected}`).toContain(expected);
      for (const forbidden of testCase.excludes) expect(message, `${testCase.rollback}: not ${forbidden}`).not.toContain(forbidden);
      // The host re-check and project reload finish before the next attempt; the selected project is still valid.
      expect(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!.disabled).toBe(false);
      expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot", projectId: "prj_launch0001" });
    }
  });

  it("never sends a retained selected project id while projects are refreshing or after their refresh failed", async () => {
    setHome();
    const selected = project({ sessions: [projectSession()] });
    host.listProjects.mockResolvedValue([selected]);
    mount(createElement(WorkbenchPage));
    await flush();
    click(document.querySelector("[data-workbench-project-open]"));
    await flush();
    expect(document.querySelector("[data-workbench-launch-project]")).not.toBeNull();
    const pending = deferred<WorkbenchProject[]>();
    host.listProjects.mockReturnValueOnce(pending.promise);
    click(document.querySelector("[data-workbench-projects-refresh]"));
    await flush();
    // Loading with retained rows: old detail may still be visible, but it is not launch authority.
    expect(document.querySelector("[data-workbench-launch-project]")).toBeNull();
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot" });
    await act(async () => { pending.reject(new Error("offline")); });
    await flush();
    expect(document.querySelector("[data-workbench-projects-error]")).not.toBeNull();
    expect(document.querySelector("[data-workbench-launch-project]")).toBeNull();
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, botId: "flow-bot" });
    host.launch.mockResolvedValueOnce({ botId: "flow-bot", threadId: "thread-without-project", task: { threadId: "thread-without-project" } });
    click(document.querySelector<HTMLButtonElement>('[data-workbench-task="script"]')!);
    await flush();
    expect(host.launch).toHaveBeenLastCalledWith({ workbenchId: SHORT_VIDEO, taskId: "script", botId: "flow-bot" });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "thread-without-project" });
  });
});
