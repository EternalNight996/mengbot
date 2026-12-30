// @vitest-environment happy-dom
// Coding workbench page: templates/stages only stage references and a visible draft; nothing sends or runs until Send.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listCodingTasks: vi.fn() }));
const storeMock = vi.hoisted(() => ({ state: { bots: [] as Array<{ id: string }> }, dispatch: vi.fn() }));
const drafts = vi.hoisted(() => ({ fillEmpty: vi.fn() }));
const picker = vi.hoisted(() => ({ pickFolder: vi.fn() }));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: storeMock.state, dispatch: storeMock.dispatch }),
  currentTaskBot: (bot: unknown) => bot,
  api: vi.fn(),
}));
vi.mock("@/lib/workbench-artifacts", () => ({ listCodingTasks: api.listCodingTasks }));
vi.mock("@/lib/drafts", () => ({ fillEmptyComposerDraft: drafts.fillEmpty }));
vi.mock("@/components/Composer", async () => {
  const { createElement } = await import("react");
  return {
    Composer: (props: { bot?: { id: string }; referenceChips?: unknown; referenceTokens?: readonly string[]; onSent?: () => void }) => createElement(
      "div", { "data-test-composer": props.bot?.id ?? "", "data-test-composer-tokens": JSON.stringify(props.referenceTokens ?? []) },
      props.referenceChips as never,
      createElement("button", { type: "button", "data-test-send": "", onClick: () => props.onSent?.() }, "send"),
    ),
  };
});

import { CodingDevPage } from "./CodingDevPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const BOT = { id: "bot-a", name: "小梦", threadId: "thread-a", mcpServers: null } as never;
const TASK = {
  id: "bot-a/thread-a/add-login", botId: "bot-a", threadId: "thread-a", slug: "add-login", title: "Add login",
  project: "acme/app", branch: "feat/login", engine: "opencode", completedStages: ["requirement", "spec"], artifactCount: 3, updatedAt: 1_700_000_000_000,
};
let hostEl: HTMLDivElement;
let root: Root;

async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
async function mount(): Promise<void> {
  await act(async () => { root.render(createElement(CodingDevPage, { bot: BOT })); });
  await flush();
}
async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy();
  await act(async () => { (el as HTMLElement).click(); });
  await flush();
}
const q = (selector: string) => hostEl.querySelector(selector);
const qa = (selector: string) => Array.from(hostEl.querySelectorAll(selector));
function tokens(): string[] { return JSON.parse(q("[data-test-composer]")?.getAttribute("data-test-composer-tokens") ?? "[]") as string[]; }

beforeEach(() => {
  (window as unknown as { ogb: unknown }).ogb = { pickFolder: picker.pickFolder };
  storeMock.state = { bots: [{ id: "bot-a" }] };
  storeMock.dispatch.mockReset();
  api.listCodingTasks.mockReset().mockResolvedValue([TASK]);
  drafts.fillEmpty.mockReset();
  picker.pickFolder.mockReset();
  hostEl = document.createElement("div");
  document.body.appendChild(hostEl);
  root = createRoot(hostEl);
});
afterEach(() => {
  act(() => root.unmount());
  hostEl.remove();
  (window as unknown as { ogb?: unknown }).ogb = undefined;
});

describe("Coding workbench page", () => {
  it("renders templates, stages, tools and recent tasks; picking only stages the composer draft", async () => {
    await mount();
    expect(qa("[data-coding-template]")).toHaveLength(5);
    expect(qa("[data-coding-stage]")).toHaveLength(6);
    expect(qa("[data-coding-tool]")).toHaveLength(3);
    expect(q("[data-coding-recent-item]")?.textContent).toContain("Add login");
    await click(q('[data-coding-template="bugfix"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("/mb-debugging"));
    expect(q('[data-workbench-ref="mb-debugging"]')?.getAttribute("data-workbench-ref-kind")).toBe("skill");
    expect(q('[data-workbench-ref="mb-testing-verification"]')).not.toBeNull();
    expect(tokens()).toEqual(["/mb-debugging", "/mb-testing-verification"]);
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    expect(q("[data-test-send]")).not.toBeNull();
    await click(q('[data-workbench-ref-remove="mb-debugging"]'));
    expect(q('[data-workbench-ref="mb-debugging"]')).toBeNull();
    await click(q("[data-test-send]"));
    expect(qa("[data-workbench-ref]")).toEqual([]);
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "select", id: "bot-a" });
  });

  it("moves between templates with the arrow keys and stages the next template", async () => {
    await mount();
    const tablist = q('[role="tablist"]');
    await act(async () => { tablist?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    await flush();
    expect(q("[data-coding-selected-template]")?.getAttribute("data-coding-selected-template")).toBe("bugfix");
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("/mb-debugging"));
    expect(storeMock.dispatch).not.toHaveBeenCalled();
  });

  it("opens a recent task thread and reports a task whose assistant is gone", async () => {
    api.listCodingTasks.mockResolvedValue([TASK, { ...TASK, id: "gone/thread-x/demo", botId: "gone", threadId: "thread-x", title: "Gone" }]);
    await mount();
    await click(q('[data-coding-recent-item="bot-a/thread-a/add-login"]'));
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "bot-a", threadId: "thread-a" });
    storeMock.dispatch.mockReset();
    await click(q('[data-coding-recent-item="gone/thread-x/demo"]'));
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    expect(q("[data-workbench-notice]")).not.toBeNull();
  });

  it("shows an error with retry when the task list cannot be read", async () => {
    api.listCodingTasks.mockReset().mockRejectedValueOnce(new Error("disk offline")).mockResolvedValueOnce([]);
    await mount();
    expect(q("[data-coding-recent-error]")?.textContent).toContain("disk offline");
    await click(q("[data-coding-recent-retry]"));
    expect(api.listCodingTasks).toHaveBeenCalledTimes(2);
    expect(q("[data-coding-recent-empty]")).not.toBeNull();
  });

  it("uses the native folder picker for Open project and falls back to a prompt without one", async () => {
    picker.pickFolder.mockResolvedValue("E:\\repo\\demo");
    await mount();
    await click(q('[data-coding-tool="open-project"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("E:\\repo\\demo"));
    expect(q('[data-workbench-ref="coding-workflow"]')).not.toBeNull();
    drafts.fillEmpty.mockReset();
    (window as unknown as { ogb?: unknown }).ogb = {};
    await click(q('[data-coding-tool="open-project"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("项目路径"));
  });
});
