// @vitest-environment happy-dom
// Real catalog store + real market client behind a scripted host `api`, with the real gallery and the
// real Workbenches market shelf rendered together. This covers the UI closed loop: load, install,
// rollback, offline activate, broken records and the gallery following the new active snapshot.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkbenchPrefsSnapshot } from "@/lib/workbench-api";
import type { WorkbenchMarketItem, WorkbenchMarketVersion } from "@/lib/workbench-market";
import type { WorkbenchPackage } from "../../shared/workbench/index.ts";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));

const apiMock = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/state/api")>();
  return { ...actual, api: apiMock };
});

const host = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const api = {
    prefs: { status: "ready", enabled: {}, pending: {}, error: null } as WorkbenchPrefsSnapshot,
    load: vi.fn(() => Promise.resolve()),
    setEnabled: vi.fn(),
    launch: vi.fn(),
    check: vi.fn(),
    listProjects: vi.fn(),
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
    subscribeWorkbenchPrefs: host.subscribe,
    workbenchPrefsSnapshot: host.snapshot,
  };
});

vi.mock("./WorkbenchProjects", async () => {
  const React = await import("react");
  return { WorkbenchProjects: () => React.createElement("div", { "data-projects-stub": "" }) };
});

import { ApiError } from "@/state/api";
import { resetWorkbenchCatalogForTests } from "@/lib/workbench-catalog";
import { isWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { officialWorkbenchRegistry } from "@/lib/workbench-host";
import { WorkbenchMarketPanel } from "./WorkbenchMarketPanel";
import { WorkbenchPage } from "./WorkbenchPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = "official-short-video";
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
    for (let i = 0; i < 14; i++) await Promise.resolve();
  });
}

function click(element: Element | null): void {
  expect(element, "control under test is rendered").not.toBeNull();
  act(() => {
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = <T extends Element = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

// ---------------------------------------------------------------------------------------------------------------
// Fixtures

interface TaskFixture { id: string; title: string; description?: string; roleId?: string }
interface ManifestFixture {
  id?: string;
  name?: string;
  tagline?: string;
  version?: string;
  icon?: string;
  groupIcon?: string;
  capabilities?: string[];
  tasks?: TaskFixture[];
  experts?: Array<{ id: string; name: string; title?: string; description?: string }>;
}

function manifest(fixtureInput: ManifestFixture = {}): WorkbenchPackage {
  const tasks = fixtureInput.tasks ?? [{ id: "script", title: "Write a script", roleId: "director" }];
  const experts = fixtureInput.experts ?? [{ id: "director", name: "Director", title: "Story lead", description: "Turns ideas into scripts." }];
  return {
    format: "mengbot.workbench",
    formatVersion: 1,
    id: fixtureInput.id ?? ID,
    name: fixtureInput.name ?? "Short video studio",
    tagline: fixtureInput.tagline ?? "Shape an idea into a shootable plan.",
    icon: fixtureInput.icon ?? "clapperboard",
    version: fixtureInput.version ?? "1.0.0",
    host: ">=0.1.36 <1.0.0",
    source: { kind: "official" },
    permissions: ["chat.context"],
    capabilities: fixtureInput.capabilities ?? ["script.plan"],
    tools: [],
    home: {
      hero: { title: "From idea to a shootable plan", subtitle: "Write the script in chat." },
      quickGroups: [{
        id: "plan",
        title: "Plan on paper",
        description: "Plain chat, no tool called.",
        ...(fixtureInput.groupIcon ? { icon: fixtureInput.groupIcon } : {}),
        tasks: tasks.map((task) => ({
          id: task.id,
          title: task.title,
          description: task.description ?? "A spoken script",
          prompt: "Write it.",
          ...(task.roleId ? { roleId: task.roleId } : {}),
          tools: [],
        })),
      }],
      experts: experts.map((expert) => ({
        id: expert.id,
        name: expert.name,
        title: expert.title ?? "Specialist",
        description: expert.description ?? "Helps with this task.",
        instructions: "Guide the writer.",
      })),
    },
  };
}

const BUILTIN_V1 = manifest();
const MARKET_V2 = manifest({ version: "2.0.0", name: "Short video studio 2", tagline: "Now with an updated script task.", tasks: [{ id: "script", title: "Write a viral script", roleId: "director" }] });
const PODCAST = manifest({
  id: "official-podcast",
  name: "Podcast studio",
  tagline: "Outline an episode from a rough idea.",
  version: "2.1.0",
  // Inherited Object.prototype names must miss the icon whitelist safely on both the card and a group.
  icon: "__proto__",
  groupIcon: "toString",
  capabilities: ["script.plan", "future.capability"],
  tasks: [{ id: "episode-outline", title: "Outline an episode", description: "A running order", roleId: "producer" }],
  experts: [{ id: "producer", name: "Producer", title: "Show runner", description: "Shapes episodes." }],
});

const builtinEntry = (value: WorkbenchPackage = BUILTIN_V1) => ({ manifest: value, origin: "builtin" as const, active: true as const });
const marketEntry = (value: WorkbenchPackage, digest = "d".repeat(64)) => ({ manifest: value, origin: "market" as const, active: true as const, digest, rawSha256: "e".repeat(64) });

function version(name: string, overrides: Partial<WorkbenchMarketVersion> = {}): WorkbenchMarketVersion {
  return { version: name, rawSha256: "a".repeat(64), bytes: 2048, installed: false, active: false, builtin: false, usable: false, ...overrides };
}

function marketItem(overrides: Partial<WorkbenchMarketItem> = {}): WorkbenchMarketItem {
  return {
    id: ID,
    title: "Short video studio",
    summary: "Shape an idea into a shootable plan.",
    versions: [],
    installed: false,
    active: false,
    activeVersion: null,
    activeSource: null,
    builtinVersion: null,
    latestVersion: "1.2.0",
    updateAvailable: false,
    ...overrides,
  };
}

const marketAnswer = (...items: WorkbenchMarketItem[]) => ({ available: true, workbenches: items });

/** Bundled 1.0.0 active, market offers 2.0.0 which has no local record yet. */
const UPDATABLE = marketItem({
  active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "2.0.0", updateAvailable: true,
  versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("2.0.0")],
});
/** Installed 2.0.0 is active; 1.1.0 and the bundled 1.0.0 are valid lower rollback targets. */
const INSTALLED_ACTIVE = marketItem({
  installed: true, active: true, activeVersion: "2.0.0", activeSource: "market", builtinVersion: "1.0.0", latestVersion: "2.0.0", updateAvailable: false,
  versions: [
    version("1.0.0", { builtin: true, usable: true }),
    version("1.1.0", { installed: true, usable: true }),
    version("2.0.0", { installed: true, usable: true, active: true }),
  ],
});
/** Rolled back to bundled 1.0.0 while verified 1.1.0 and 2.0.0 stay installed. */
const ROLLED_BACK = marketItem({
  installed: true, active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "2.0.0", updateAvailable: true,
  versions: [
    version("1.0.0", { builtin: true, usable: true, active: true }),
    version("1.1.0", { installed: true, usable: true }),
    version("2.0.0", { installed: true, usable: true }),
  ],
});

function galleryState(): void {
  fixture.state = { workbenchFocus: { view: "gallery" }, bots: [], deletingBots: {}, selectedId: "" };
}

function Harness({ market = true }: { market?: boolean }) {
  return createElement("div", null,
    createElement("section", { "data-gallery-host": "" }, createElement(WorkbenchPage)),
    market ? createElement("section", { "data-market-host": "" }, createElement(WorkbenchMarketPanel)) : null,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Scripted host routing

type Script = { value: unknown } | { error: unknown };
let catalogQueue: Script[] = [];
let marketQueue: Script[] = [];
let releaseQueue: Script[] = [];

function serve(queue: Script[], label: string): Promise<unknown> {
  const next = queue.length > 1 ? queue.shift() : queue[0];
  if (!next) return Promise.reject(new Error(`test: no ${label} answer queued`));
  return "error" in next ? Promise.reject(next.error) : Promise.resolve(next.value);
}

const apiCalls = (path: string) => apiMock.mock.calls.filter((call) => call[0] === path);
const releaseCalls = (path: string) => apiCalls(`/api/workbenches/${path}`);

const ALL_OK = { script: { ok: true }, "episode-outline": { ok: true } };

beforeEach(() => {
  fixture.dispatch.mockReset();
  host.load.mockClear();
  host.setEnabled.mockReset();
  host.launch.mockReset();
  host.check.mockReset().mockResolvedValue(ALL_OK);
  host.listProjects.mockReset().mockResolvedValue([]);
  host.setPrefs({ status: "ready", enabled: {}, pending: {}, error: null });
  resetWorkbenchCatalogForTests();
  catalogQueue = [];
  marketQueue = [];
  releaseQueue = [];
  apiMock.mockReset();
  apiMock.mockImplementation((path: string) => {
    if (path === "/api/workbenches") return serve(catalogQueue, "catalog");
    if (path === "/api/workbenches/market") return serve(marketQueue, "market");
    if (path === "/api/workbenches/install" || path === "/api/workbenches/rollback" || path === "/api/workbenches/activate") {
      return serve(releaseQueue, "release");
    }
    return Promise.reject(new Error(`test: unexpected api call ${path}`));
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const container of containers.splice(0)) container.remove();
  document.body.innerHTML = "";
});

// ---------------------------------------------------------------------------------------------------------------

describe("workbench gallery follows the host snapshot", () => {
  it("shows loading (not empty), surfaces a real failure with retry, and renders the host catalog after recovery", async () => {
    galleryState();
    const pending = deferred<unknown>();
    catalogQueue = [{ value: pending.promise }, { value: { workbenches: [builtinEntry()] } }];
    mount(createElement(Harness, { market: false }));
    await flush();
    expect(q("[data-workbench-catalog-loading]")).not.toBeNull();
    expect(q("[data-workbench-empty]")).toBeNull();
    expect(q("[data-workbench-card]")).toBeNull();
    expect(q("[data-workbench-catalog-error]")).toBeNull();

    pending.reject(new Error("offline"));
    await flush();
    expect(q("[data-workbench-catalog-error]")?.textContent ?? "").toContain("Couldn't load the workbench list from the host");
    expect(q("[data-workbench-empty]")).toBeNull();
    expect(q("[data-workbench-card]")).toBeNull();
    expect(qa("[data-workbench-task]")).toHaveLength(0);

    click(q("[data-workbench-catalog-retry]"));
    await flush();
    expect(q("[data-workbench-card='official-short-video']")).not.toBeNull();
    expect(q("[data-workbench-card='official-short-video']")?.textContent ?? "").toContain("Short video studio");
    expect(q("[data-workbench-catalog-error]")).toBeNull();
    expect(q("[data-workbench-catalog-loading]")).toBeNull();
    expect(apiCalls("/api/workbenches")).toHaveLength(2);
  });

  it("shows the empty state only after a successful answer that really lists no workbench", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [] } }];
    mount(createElement(Harness, { market: false }));
    await flush();
    expect(q("[data-workbench-empty]")).not.toBeNull();
    expect(q("[data-workbench-catalog-error]")).toBeNull();
    expect(q("[data-workbench-catalog-loading]")).toBeNull();
  });

  it("keeps bundled workbenches visible with no market key and reports the market as unavailable, not empty", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }];
    marketQueue = [{ error: new ApiError("market unavailable", 503, { code: "market_unavailable", error: "The workbench market is not available right now." }) }];
    mount(createElement(Harness));
    await flush();
    const card = q("[data-workbench-card='official-short-video']");
    expect(card?.getAttribute("data-workbench-origin")).toBe("builtin");
    expect(card?.textContent ?? "").toContain("Short video studio");
    expect(card?.textContent ?? "").toContain("Built in");
    expect(q("[data-workbench-market-unavailable]")?.textContent ?? "").toContain("isn't configured or can't be reached");
    expect(q("[data-workbench-market-empty]")).toBeNull();
    expect(q("[data-workbench-market-list]")).toBeNull();
    expect(q("[data-workbench-market-error]")).toBeNull();

    marketQueue = [{ value: marketAnswer(UPDATABLE) }];
    click(q("[data-workbench-market-retry]"));
    await flush();
    expect(q("[data-workbench-market-item='official-short-video']")).not.toBeNull();
    expect(q("[data-workbench-market-unavailable]")).toBeNull();
  });

  it("renders a market-only official workbench from the manifest, with unknown icons and capabilities handled safely", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [builtinEntry(), marketEntry(PODCAST)] } }];
    mount(createElement(Harness, { market: false }));
    await flush();
    const card = q("[data-workbench-card='official-podcast']");
    expect(card?.getAttribute("data-workbench-origin")).toBe("market");
    expect(card?.textContent ?? "").toContain("Podcast studio");
    expect(card?.textContent ?? "").toContain("Official market release");
    expect(card?.textContent ?? "").toContain("Outline an episode from a rough idea.");
    // "__proto__" (and similar inherited names) must fall back to the bundled layout glyph, not crash.
    expect(card?.querySelector("svg")?.getAttribute("class") ?? "").toContain("lucide-layout-grid");
  });

  it("opens a market-only workbench home whose dynamic task cards launch through the host", async () => {
    fixture.state = {
      workbenchFocus: { view: "home", workbenchId: "official-podcast" },
      bots: [{ id: "flow-bot", threadId: "flow-thread", tasks: [] }],
      deletingBots: {},
      selectedId: "flow-bot",
    };
    host.check.mockResolvedValue({ "episode-outline": { ok: true } });
    host.launch.mockResolvedValue({ botId: "flow-bot", threadId: "bound-thread", task: { threadId: "bound-thread" } });
    catalogQueue = [{ value: { workbenches: [builtinEntry(), marketEntry(PODCAST)] } }];
    mount(createElement(Harness, { market: false }));
    await flush();
    expect(host.check).toHaveBeenCalledWith({ workbenchId: "official-podcast", botId: "flow-bot" });
    expect(q("h1")?.textContent).toBe("From idea to a shootable plan");
    expect(q("[data-workbench-group='plan']")?.textContent ?? "").toContain("Plan on paper");
    // A hostile group icon key ("toString") also falls back safely instead of resolving an inherited value.
    expect(q("[data-workbench-group='plan'] svg")?.getAttribute("class") ?? "").toContain("lucide-layout-grid");
    expect(q("[data-workbench-capabilities]")?.textContent ?? "").toContain("future.capability");
    expect(q("[data-workbench-experts]")?.textContent ?? "").toContain("Producer");
    const task = q<HTMLButtonElement>("[data-workbench-task='episode-outline']");
    expect(task?.textContent ?? "").toContain("Outline an episode");
    expect(task?.textContent ?? "").toContain("Producer");
    expect(task?.disabled).toBe(false);
    click(task);
    await flush();
    expect(host.launch).toHaveBeenCalledTimes(1);
    expect(host.launch).toHaveBeenCalledWith({ workbenchId: "official-podcast", taskId: "episode-outline", botId: "flow-bot" });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "bound-thread" });
  });

  it("shows a loading or failed catalog on a home view instead of claiming the workbench does not exist", async () => {
    fixture.state = { workbenchFocus: { view: "home", workbenchId: ID }, bots: [], deletingBots: {}, selectedId: "" };
    const pending = deferred<unknown>();
    catalogQueue = [{ value: pending.promise }, { value: { workbenches: [] } }];
    mount(createElement(Harness, { market: false }));
    await flush();
    expect(q("[data-workbench-catalog-loading]")).not.toBeNull();
    expect(q("[data-workbench-not-found]")).toBeNull();

    pending.reject(new Error("offline"));
    await flush();
    expect(q("[data-workbench-catalog-error]")?.textContent ?? "").toContain("Couldn't refresh the workbench list from the host, so this workbench can't be opened or started right now");
    expect(q("[data-workbench-not-found]")).toBeNull();

    click(q("[data-workbench-catalog-retry]"));
    await flush();
    // A successful answer without this id is the only case that says "not found".
    expect(q("[data-workbench-not-found]")).not.toBeNull();
    expect(q("[data-workbench-catalog-error]")).toBeNull();
  });
});

describe("workbench market shelf actions", () => {
  it("installs an update once while pending, never optimistically, then refreshes the market and the open gallery", async () => {
    galleryState();
    const release = deferred<unknown>();
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }, { value: { workbenches: [marketEntry(MARKET_V2)] } }];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [{ value: release.promise }];
    mount(createElement(Harness));
    await flush();

    // Initial state is exactly what the host answered.
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    const item = q("[data-workbench-market-item='official-short-video']");
    expect(item?.textContent ?? "").toContain("Short video studio");
    expect(item?.textContent ?? "").toContain("Shape an idea into a shootable plan.");
    expect(item?.textContent ?? "").toContain("Latest v2.0.0");
    expect(item?.textContent ?? "").toContain("Bundled v1.0.0");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(q("[data-workbench-market-badge='update']")).not.toBeNull();
    expect(q("[data-workbench-market-version='1.0.0']")?.getAttribute("data-builtin")).toBe("true");
    expect(q("[data-workbench-market-version='2.0.0']")?.getAttribute("data-installed")).toBe("false");
    const install = q<HTMLButtonElement>("[data-workbench-market-action='install']");
    expect(install?.getAttribute("data-workbench-market-target")).toBe("2.0.0");
    expect(install?.textContent).toBe("Update to v2.0.0");

    click(install);
    expect(q<HTMLButtonElement>("[data-workbench-market-action='install']")?.disabled).toBe(true);
    expect(q("[data-workbench-market-action='install']")?.getAttribute("aria-busy")).toBe("true");
    expect(q("[data-workbench-market-action='install']")?.textContent ?? "").toContain("Updating to v2.0.0…");
    click(q("[data-workbench-market-action='install']"));
    click(q("[data-workbench-market-action='install']"));
    expect(releaseCalls("install")).toHaveLength(1);
    expect(releaseCalls("install")[0]?.[1]).toMatchObject({ method: "POST", body: JSON.stringify({ id: ID, version: "2.0.0" }) });
    // Nothing moved yet: no optimistic state, no catalog/market refresh.
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(apiCalls("/api/workbenches")).toHaveLength(1);
    expect(apiCalls("/api/workbenches/market")).toHaveLength(1);

    await act(async () => { release.resolve({ ok: true, id: ID, version: "2.0.0", idempotent: false }); });
    await flush();

    expect(apiCalls("/api/workbenches")).toHaveLength(2);
    expect(apiCalls("/api/workbenches/market")).toHaveLength(2);
    expect(q("[data-workbench-market-notice='ok']")?.textContent ?? "").toContain("Updated to v2.0.0.");
    // The gallery now renders the newly active signed release straight from the refreshed host snapshot.
    const card = q("[data-workbench-card='official-short-video']");
    expect(card?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
    expect(card?.getAttribute("data-workbench-origin")).toBe("market");
    expect(card?.textContent ?? "").toContain("Short video studio 2");
    expect(card?.textContent ?? "").toContain("Official market release");
    expect(card?.textContent ?? "").not.toContain("Built in");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-market-action='install']")).toBeNull();
    expect(q("[data-workbench-market-action='activate']")).toBeNull();
    expect(qa("[data-workbench-market-action='rollback']").map((button) => button.getAttribute("data-workbench-market-target"))).toEqual(["1.1.0", "1.0.0"]);
    expect(q("[data-workbench-market-badge='update']")).toBeNull();
  });

  it("shows a failed install with the host reason, keeps every state unchanged, and lets the person retry", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }, { value: { workbenches: [marketEntry(MARKET_V2)] } }];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [
      { error: new ApiError("release invalid", 422, { code: "release_invalid", error: "build mismatch" }) },
      { value: { ok: true, id: ID, version: "2.0.0", idempotent: false } },
    ];
    mount(createElement(Harness));
    await flush();
    click(q("[data-workbench-market-action='install']"));
    await flush();

    const alert = q("[data-workbench-market-action-error]");
    expect(alert?.textContent ?? "").toContain("failed verification");
    expect(alert?.textContent ?? "").not.toContain("build mismatch");
    expect(q("[data-workbench-market-notice='ok']")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(apiCalls("/api/workbenches")).toHaveLength(1);
    expect(apiCalls("/api/workbenches/market")).toHaveLength(1);
    const installAgain = q<HTMLButtonElement>("[data-workbench-market-action='install']");
    expect(installAgain?.disabled).toBe(false);
    expect(installAgain?.getAttribute("aria-busy")).toBe("false");

    click(q("[data-workbench-market-action-retry]"));
    await flush();
    expect(releaseCalls("install")).toHaveLength(2);
    expect(releaseCalls("install")[1]?.[1]).toMatchObject({ method: "POST", body: JSON.stringify({ id: ID, version: "2.0.0" }) });
    expect(q("[data-workbench-market-action-error]")).toBeNull();
    expect(q("[data-workbench-market-notice='ok']")?.textContent ?? "").toContain("Updated to v2.0.0.");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
  });

  it("rolls back to a valid lower version, then activates the verified installed update offline, with the gallery following each step", async () => {
    galleryState();
    catalogQueue = [
      { value: { workbenches: [marketEntry(MARKET_V2)] } },
      { value: { workbenches: [builtinEntry()] } },
      { value: { workbenches: [marketEntry(MARKET_V2)] } },
    ];
    marketQueue = [{ value: marketAnswer(INSTALLED_ACTIVE) }, { value: marketAnswer(ROLLED_BACK) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [
      { value: { ok: true, id: ID, version: "1.0.0", idempotent: false } },
      { value: { ok: true, id: ID, version: "2.0.0", idempotent: false } },
    ];
    mount(createElement(Harness));
    await flush();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-origin")).toBe("market");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-market-action='install']")).toBeNull();
    expect(q("[data-workbench-market-action='activate']")).toBeNull();
    const rollbacks = qa<HTMLButtonElement>("[data-workbench-market-action='rollback']");
    expect(rollbacks.map((button) => button.getAttribute("data-workbench-market-target"))).toEqual(["1.1.0", "1.0.0"]);
    expect(rollbacks[1]?.textContent).toBe("Roll back to bundled v1.0.0");

    click(rollbacks[1]!);
    await flush();
    expect(releaseCalls("rollback")).toHaveLength(1);
    expect(releaseCalls("rollback")[0]?.[1]).toMatchObject({ method: "POST", body: JSON.stringify({ id: ID, version: "1.0.0" }) });
    expect(releaseCalls("install")).toHaveLength(0);
    expect(q("[data-workbench-market-notice='ok']")?.textContent ?? "").toContain("Rolled back to v1.0.0.");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-origin")).toBe("builtin");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(qa("[data-workbench-market-action='rollback']")).toHaveLength(0);
    expect(q("[data-workbench-market-action='install']")).toBeNull();
    const activate = q<HTMLButtonElement>("[data-workbench-market-action='activate']");
    expect(activate?.getAttribute("data-workbench-market-target")).toBe("2.0.0");
    expect(activate?.textContent).toBe("Activate installed v2.0.0");
    // The installed higher version is still shown as verified and installed, just not active.
    expect(q("[data-workbench-market-version='2.0.0']")?.getAttribute("data-usable")).toBe("true");
    expect(q("[data-workbench-market-version='2.0.0']")?.getAttribute("data-active")).toBe("false");

    click(activate);
    await flush();
    expect(releaseCalls("activate")).toHaveLength(1);
    expect(releaseCalls("activate")[0]?.[1]).toMatchObject({ method: "POST", body: JSON.stringify({ id: ID, version: "2.0.0" }) });
    expect(releaseCalls("install")).toHaveLength(0);
    expect(q("[data-workbench-market-notice='ok']")?.textContent ?? "").toContain("Activated v2.0.0.");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-origin")).toBe("market");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(apiCalls("/api/workbenches")).toHaveLength(3);
  });

  it("reports a record that exists but cannot be verified, and offers no normal action that would fail", async () => {
    galleryState();
    const broken = marketItem({
      installed: true, active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "2.0.0", updateAvailable: true,
      versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("2.0.0", { installed: true, usable: false })],
    });
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }];
    marketQueue = [{ value: marketAnswer(broken) }];
    mount(createElement(Harness));
    await flush();
    const item = q("[data-workbench-market-item='official-short-video']");
    expect(item?.getAttribute("data-workbench-market-installed")).toBe("true");
    expect(q("[data-workbench-market-unusable]")?.textContent ?? "").toContain("none of them can be verified");
    expect(q("[data-workbench-market-version='2.0.0'] [data-workbench-market-version-badge='broken']")?.textContent).toBe("Damaged or unverifiable");
    expect(q("[data-workbench-market-version='2.0.0'] [data-workbench-market-version-badge='installed']")).not.toBeNull();
    expect(q("[data-workbench-market-version='2.0.0'] [data-workbench-market-version-badge='usable']")).toBeNull();
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(qa("[data-workbench-market-action]")).toHaveLength(0);
    expect(q("[data-workbench-market-broken-hint]")?.textContent ?? "").toContain("gets no activate or rollback button");
    // Only the two reads happened; no install/activate/rollback was attempted against the damaged record.
    expect(apiMock.mock.calls.map((call) => call[0]).sort()).toEqual(["/api/workbenches", "/api/workbenches/market", "/api/workbenches/drafts"].sort());
  });

  it("shows a damaged store and an available:false market as honest errors/unavailable with a retry, never as an empty market", async () => {
    marketQueue = [
      { error: new ApiError("store invalid", 503, { code: "store_invalid", error: "store invalid" }) },
      { value: marketAnswer(ROLLED_BACK) },
      { value: { available: false } },
    ];
    mount(createElement(WorkbenchMarketPanel));
    await flush();
    expect(q("[data-workbench-market-error]")?.textContent ?? "").toContain("install store is damaged");
    expect(q("[data-workbench-market-empty]")).toBeNull();
    expect(q("[data-workbench-market-list]")).toBeNull();

    click(q("[data-workbench-market-retry]"));
    await flush();
    expect(q("[data-workbench-market-item='official-short-video']")).not.toBeNull();
    expect(q("[data-workbench-market-error]")).toBeNull();

    // Refresh -> explicit available:false is unavailable, not "no products".
    click(q("[data-workbench-market-refresh]"));
    await flush();
    expect(q("[data-workbench-market-unavailable]")).not.toBeNull();
    expect(q("[data-workbench-market-empty]")).toBeNull();
    expect(q("[data-workbench-market-list]")).toBeNull();
  });

  it("shows a 403 refusal for activation, keeps the previous active version and allows trying again", async () => {
    marketQueue = [{ value: marketAnswer(ROLLED_BACK) }];
    releaseQueue = [{ error: new ApiError("forbidden", 403, { code: "admin_required", error: "Administrator access is required to activate an installed workbench." }) }];
    mount(createElement(WorkbenchMarketPanel));
    await flush();
    click(q("[data-workbench-market-action='activate']"));
    await flush();
    const alert = q("[data-workbench-market-action-error]");
    expect(alert?.textContent ?? "").toContain("Administrator access is required");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(q("[data-workbench-market-notice='ok']")).toBeNull();
    expect(apiCalls("/api/workbenches/market")).toHaveLength(1);
    expect(releaseCalls("activate")).toHaveLength(1);
    const activate = q<HTMLButtonElement>("[data-workbench-market-action='activate']");
    expect(activate?.disabled).toBe(false);
    expect(activate?.getAttribute("aria-busy")).toBe("false");
    expect(q("[data-workbench-market-action-retry]")).not.toBeNull();
  });

  it("offers only install for a market-only workbench with no active version and no local record", async () => {
    const fresh = marketItem({
      id: "official-podcast", title: "Podcast studio", summary: "Outline an episode from a rough idea.", latestVersion: "1.0.0",
      versions: [version("1.0.0")],
    });
    marketQueue = [{ value: marketAnswer(fresh) }];
    mount(createElement(WorkbenchMarketPanel));
    await flush();
    expect(q("[data-workbench-market-no-active]")?.textContent).toBe("No active version right now.");
    expect(q("[data-workbench-market-active-line]")).toBeNull();
    const actions = qa<HTMLButtonElement>("[data-workbench-market-action]");
    expect(actions).toHaveLength(1);
    expect(actions[0]?.getAttribute("data-workbench-market-action")).toBe("install");
    expect(actions[0]?.textContent).toBe("Install v1.0.0");
  });

  it("blocks an open home while a post-install catalog refresh is delayed, then shows a blocking error with retry and only preflights the new version after recovery", async () => {
    fixture.state = {
      workbenchFocus: { view: "home", workbenchId: ID },
      bots: [{ id: "flow-bot", threadId: "flow-thread", tasks: [] }],
      deletingBots: {},
      selectedId: "flow-bot",
    };
    const refresh = deferred<unknown>();
    catalogQueue = [
      { value: { workbenches: [builtinEntry()] } },
      { value: refresh.promise },
      { value: { workbenches: [marketEntry(MARKET_V2)] } },
    ];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [{ value: { ok: true, id: ID, version: "2.0.0", idempotent: false } }];
    mount(createElement(Harness));
    await flush();
    // The v1 home is open and preflighted before anything changes. (Built-in copy is the bundled display overlay.)
    const bundledTaskTitle = officialWorkbenchRegistry("en").list()[0]!.home.quickGroups
      .flatMap((group) => group.tasks).find((task) => task.id === "script")!.title;
    expect(q("h1")?.textContent).toBe(officialWorkbenchRegistry("en").list()[0]!.home.hero.title);
    expect(document.body.textContent ?? "").toContain("Version 1.0.0");
    expect(q("[data-workbench-task='script']")?.textContent ?? "").toContain(bundledTaskTitle);
    expect(host.check).toHaveBeenCalledTimes(1);
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: ID, botId: "flow-bot" });

    click(q("[data-workbench-market-action='install']"));
    await flush();
    // The host confirmed 2.0.0 and the market view already shows it, while the catalog refresh is still delayed.
    expect(releaseCalls("install")).toHaveLength(1);
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-home-refreshing]")).not.toBeNull();
    // The old v1 home is no longer presented as current or startable: no version line, no task cards, no preflight.
    expect(document.body.textContent ?? "").not.toContain("Version 1.0.0");
    expect(document.body.textContent ?? "").not.toContain(bundledTaskTitle);
    expect(qa("[data-workbench-task]")).toHaveLength(0);
    expect(q("[data-workbench-catalog-error]")).toBeNull();
    expect(host.check).toHaveBeenCalledTimes(1);

    await act(async () => { refresh.reject(new Error("catalog offline")); });
    await flush();
    // The market stays updated; the home is now a blocking catalog error with an enabled retry.
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-home-catalog-error]")).not.toBeNull();
    expect(q("[data-workbench-catalog-error]")?.textContent ?? "").toContain("Couldn't refresh the workbench list from the host, so this workbench can't be opened or started right now");
    const retry = q<HTMLButtonElement>("[data-workbench-catalog-retry]");
    expect(retry).not.toBeNull();
    expect(retry?.disabled).toBe(false);
    expect(q("[data-workbench-home-refreshing]")).toBeNull();
    expect(document.body.textContent ?? "").not.toContain("Version 1.0.0");
    expect(document.body.textContent ?? "").not.toContain(bundledTaskTitle);
    expect(qa("[data-workbench-task]")).toHaveLength(0);
    expect(host.check).toHaveBeenCalledTimes(1);

    click(retry);
    await flush();
    expect(apiCalls("/api/workbenches")).toHaveLength(3);
    expect(q("[data-workbench-catalog-error]")).toBeNull();
    expect(document.body.textContent ?? "").toContain("Short video studio 2");
    expect(document.body.textContent ?? "").toContain("Version 2.0.0");
    expect(q("[data-workbench-task='script']")?.textContent ?? "").toContain("Write a viral script");
    expect(host.check).toHaveBeenCalledTimes(2);
    expect(host.check).toHaveBeenLastCalledWith({ workbenchId: ID, botId: "flow-bot" });
  });

  it("marks gallery cards outdated while a post-install catalog refresh is pending or failed, blocks opening them, and re-enables only after retry succeeds", async () => {
    galleryState();
    const refresh = deferred<unknown>();
    catalogQueue = [
      { value: { workbenches: [builtinEntry()] } },
      { value: refresh.promise },
      { value: { workbenches: [marketEntry(MARKET_V2)] } },
    ];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [{ value: { ok: true, id: ID, version: "2.0.0", idempotent: false } }];
    mount(createElement(Harness));
    await flush();
    expect(q<HTMLButtonElement>("[data-workbench-open='official-short-video']")?.disabled).toBe(false);

    click(q("[data-workbench-market-action='install']"));
    await flush();
    expect(q("[data-workbench-catalog-refreshing]")).not.toBeNull();
    expect(q("[data-workbench-card='official-short-video'] [data-workbench-badge='stale']")).not.toBeNull();
    expect(q<HTMLButtonElement>("[data-workbench-open='official-short-video']")?.disabled).toBe(true);
    // Still the last answer (v1) during the refresh; it is explicitly marked outdated, not current.
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");

    await act(async () => { refresh.reject(new Error("catalog offline")); });
    await flush();
    expect(q("[data-workbench-catalog-error]")).not.toBeNull();
    expect(q<HTMLButtonElement>("[data-workbench-open='official-short-video']")?.disabled).toBe(true);
    expect(q("[data-workbench-catalog-refreshing]")).toBeNull();
    const retry = q<HTMLButtonElement>("[data-workbench-catalog-retry]");
    expect(retry?.disabled).toBe(false);

    click(retry);
    await flush();
    expect(q("[data-workbench-catalog-error]")).toBeNull();
    expect(q("[data-workbench-badge='stale']")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
    expect(q<HTMLButtonElement>("[data-workbench-open='official-short-video']")?.disabled).toBe(false);
  });

  it("re-reads both the market and the active catalog on manual Refresh so changes made elsewhere appear in the gallery", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }, { value: { workbenches: [marketEntry(MARKET_V2)] } }];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    mount(createElement(Harness));
    await flush();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v1.0.0 (bundled)");
    expect(apiCalls("/api/workbenches")).toHaveLength(1);

    click(q("[data-workbench-market-refresh]"));
    await flush();
    expect(releaseCalls("install")).toHaveLength(0);
    expect(apiCalls("/api/workbenches/market")).toHaveLength(2);
    expect(apiCalls("/api/workbenches")).toHaveLength(2);
    // Another window or an administrator changed the active release: both views show the host's current answer.
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-origin")).toBe("market");
  });

  it("reports a lost response as an unconfirmed outcome, never as 'nothing was changed', and a refresh shows what the host actually did", async () => {
    galleryState();
    catalogQueue = [{ value: { workbenches: [builtinEntry()] } }, { value: { workbenches: [marketEntry(MARKET_V2)] } }];
    marketQueue = [{ value: marketAnswer(UPDATABLE) }, { value: marketAnswer(INSTALLED_ACTIVE) }];
    releaseQueue = [{ error: new Error("socket closed") }];
    mount(createElement(Harness));
    await flush();
    click(q("[data-workbench-market-action='install']"));
    await flush();
    const alert = q("[data-workbench-market-action-error]");
    expect(alert?.textContent ?? "").toContain("may or may not have applied it");
    expect(alert?.textContent ?? "").toContain("Refresh to see the current state");
    expect(alert?.textContent ?? "").toContain("idempotent");
    expect(alert?.textContent ?? "").not.toContain("Nothing was changed");
    expect(alert?.textContent ?? "").not.toContain("socket closed");
    // The host may have committed after all: the gallery keeps showing the last confirmed snapshot until refreshed.
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("1.0.0");
    expect(apiCalls("/api/workbenches")).toHaveLength(1);
    // Manual Refresh re-reads both authorities; the host in fact committed 2.0.0.
    click(q("[data-workbench-market-refresh]"));
    await flush();
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-card-version")).toBe("2.0.0");
    expect(q("[data-workbench-market-action-error]")).toBeNull();
  });

  it("does not call a delisted but verified active install damaged, explains it, and still offers rollback to the bundled baseline", async () => {
    galleryState();
    const delisted = marketItem({
      installed: true, active: true, activeVersion: "2.0.0", activeSource: "market", builtinVersion: "1.0.0", latestVersion: "1.0.0", updateAvailable: false,
      // The index no longer lists the active 2.0.0 at all: only the bundled baseline remains listed.
      versions: [version("1.0.0", { builtin: true, usable: true })],
    });
    catalogQueue = [{ value: { workbenches: [marketEntry(MARKET_V2)] } }];
    marketQueue = [{ value: marketAnswer(delisted) }];
    mount(createElement(Harness));
    await flush();
    const card = q("[data-workbench-market-item='official-short-video']");
    expect(card?.getAttribute("data-workbench-market-active")).toBe("true");
    expect(card?.getAttribute("data-workbench-market-installed")).toBe("true");
    expect(card?.getAttribute("data-workbench-market-delisted")).toBe("true");
    expect(q("[data-workbench-market-unusable]")).toBeNull();
    expect(qa("[data-workbench-market-version-badge='broken']")).toHaveLength(0);
    expect(q("[data-workbench-market-delisted]")?.textContent ?? "").toContain("verified local install that the market no longer lists");
    expect(q("[data-workbench-market-delisted]")?.textContent ?? "").toContain("stays usable as the active version");
    expect(q("[data-workbench-market-active-line]")?.textContent).toBe("Active: v2.0.0 (installed from the market)");
    const rollback = q<HTMLButtonElement>("[data-workbench-market-action='rollback']");
    expect(rollback?.getAttribute("data-workbench-market-target")).toBe("1.0.0");
    expect(rollback?.textContent).toBe("Roll back to bundled v1.0.0");
    expect(q("[data-workbench-market-action='install']")).toBeNull();
    expect(q("[data-workbench-market-action='activate']")).toBeNull();
  });
});

describe("confirmed market installs join the workspace list", () => {
  beforeEach(() => {
    localStorage.clear();
    resetWorkspaceMembersForTests();
  });
  afterEach(() => {
    localStorage.clear();
    resetWorkspaceMembersForTests();
  });

  const freshPodcast = () => marketItem({
    id: "official-podcast", title: "Podcast studio", summary: "Outline an episode from a rough idea.", latestVersion: "1.0.0",
    versions: [version("1.0.0")],
  });

  it("adds a market-only workbench only after the host confirms the install", async () => {
    const release = deferred<unknown>();
    marketQueue = [{ value: marketAnswer(freshPodcast()) }];
    releaseQueue = [{ value: release.promise }];
    mount(createElement(WorkbenchMarketPanel));
    await flush();
    expect(isWorkspaceMember("official-podcast")).toBe(false);
    click(q("[data-workbench-market-action='install']"));
    // In flight: no optimistic membership.
    expect(releaseCalls("install")).toHaveLength(1);
    expect(isWorkspaceMember("official-podcast")).toBe(false);
    await act(async () => { release.resolve({ ok: true, id: "official-podcast", version: "1.0.0", idempotent: false }); });
    await flush();
    expect(isWorkspaceMember("official-podcast")).toBe(true);
    expect(JSON.parse(localStorage.getItem("mengbot.workspace-members.v1")!)).toEqual({ version: 1, added: ["official-podcast"] });
  });

  it("never adds a workbench whose install the host refused or could not confirm", async () => {
    marketQueue = [{ value: marketAnswer(freshPodcast()) }];
    releaseQueue = [{ error: new ApiError("release invalid", 422, { code: "release_invalid", error: "bad signature" }) }];
    mount(createElement(WorkbenchMarketPanel));
    await flush();
    click(q("[data-workbench-market-action='install']"));
    await flush();
    expect(q("[data-workbench-market-action-error]")).not.toBeNull();
    expect(isWorkspaceMember("official-podcast")).toBe(false);
  });
});
