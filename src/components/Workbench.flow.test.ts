// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkbenchPrefsSnapshot, WorkbenchTaskCheck } from "@/lib/workbench-api";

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
    subscribeWorkbenchPrefs: host.subscribe,
    workbenchPrefsSnapshot: host.snapshot,
  };
});

import { replaceComposerDraftText, currentDraftText } from "@/lib/drafts";
import { WorkbenchPage } from "./WorkbenchPage";
import { WorkbenchSessionBar } from "./WorkbenchSessionBar";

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
  host.load.mockClear();
  host.setEnabled.mockReset();
  host.launch.mockReset();
  host.check.mockReset().mockResolvedValue(ALL_OK);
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

    await act(async () => { release({ botId: "flow-bot", threadId: "bound-thread", task: { threadId: "bound-thread" } }); });
    await flush();
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "flow-bot", threadId: "bound-thread" });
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
});
