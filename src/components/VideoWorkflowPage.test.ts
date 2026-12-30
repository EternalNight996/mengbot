// @vitest-environment happy-dom
// Video workflow workbench page: template/stage/app picks only stage references and drafts; skill status is honest
// and a missing skill stages an install/verify prompt instead of pretending to run.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listVideoWorkflowProjects: vi.fn(), skills: vi.fn() }));
const storeMock = vi.hoisted(() => ({ state: { bots: [] as Array<{ id: string }> }, dispatch: vi.fn() }));
const drafts = vi.hoisted(() => ({ fillEmpty: vi.fn() }));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: storeMock.state, dispatch: storeMock.dispatch }),
  currentTaskBot: (bot: unknown) => bot,
  api: (...args: unknown[]) => api.skills(...args),
}));
vi.mock("@/lib/workbench-artifacts", () => ({ listVideoWorkflowProjects: api.listVideoWorkflowProjects }));
vi.mock("@/lib/drafts", () => ({ fillEmptyComposerDraft: drafts.fillEmpty }));
vi.mock("@/lib/jianying-mcp", () => ({ JIANYING_SERVER_NAME: "jianying" }));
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

import { VideoWorkflowPage } from "./VideoWorkflowPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const BOT = { id: "bot-a", name: "小梦", threadId: "thread-a", mcpServers: ["fetch"] as string[] | null } as never;
const PROJECT = {
  id: "bot-a/thread-a/launch-teaser", botId: "bot-a", threadId: "thread-a", slug: "launch-teaser", title: "Launch teaser", template: "marketing",
  completedStages: ["topic", "script"], artifactCount: 4, updatedAt: 1_700_000_000_000,
};
const READY_SKILLS = { skills: [
  { name: "mxai-creative", enabled: true }, { name: "xyq-marketing-skill", enabled: false },
  { name: "xyq-short-drama-skill", enabled: true }, { name: "mxapi", enabled: true },
] };
let hostEl: HTMLDivElement;
let root: Root;

async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
async function mount(): Promise<void> {
  await act(async () => { root.render(createElement(VideoWorkflowPage, { bot: BOT })); });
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
  storeMock.state = { bots: [{ id: "bot-a" }] };
  storeMock.dispatch.mockReset();
  api.listVideoWorkflowProjects.mockReset().mockResolvedValue([PROJECT]);
  api.skills.mockReset().mockResolvedValue(READY_SKILLS);
  drafts.fillEmpty.mockReset();
  hostEl = document.createElement("div");
  document.body.appendChild(hostEl);
  root = createRoot(hostEl);
});
afterEach(() => { act(() => root.unmount()); hostEl.remove(); });

describe("Video workflow workbench page", () => {
  it("shows real skill status per template, stages a ready template's references, and only guides install for a missing skill", async () => {
    await mount();
    expect(api.skills).toHaveBeenCalledWith("/api/bots/bot-a/skills?threadId=thread-a");
    expect(q('[data-video-workflow-template="talking-head"]')?.getAttribute("data-video-workflow-skill-status")).toBe("installed");
    expect(q('[data-video-workflow-template="marketing"]')?.getAttribute("data-video-workflow-skill-status")).toBe("missing");
    expect(q('[data-video-workflow-template="short-drama"]')?.getAttribute("data-video-workflow-skill-status")).toBe("installed");
    // Missing primary skill: an install/verify prompt is staged, no skill chip is pretended to be active.
    await click(q('[data-video-workflow-template="marketing"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("xyq-marketing-skill"));
    expect(q('[data-workbench-ref="xyq-marketing-skill"]')).toBeNull();
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    // Ready template: skill + plugin chips and their tokens are staged for Send.
    await click(q('[data-video-workflow-template="talking-head"]'));
    expect(drafts.fillEmpty).toHaveBeenLastCalledWith("bot:bot-a:thread-a", expect.stringContaining("口播"));
    expect(q('[data-workbench-ref="mxai-creative"]')?.getAttribute("data-workbench-ref-kind")).toBe("skill");
    expect(q('[data-workbench-ref="jianying"]')?.getAttribute("data-workbench-ref-kind")).toBe("plugin");
    expect(tokens()).toEqual(["/mxai-creative", "#jianying"]);
    expect(storeMock.dispatch).not.toHaveBeenCalled();
  });

  it("stages the selected template's references with a stage prompt and never auto-sends", async () => {
    await mount();
    await click(q('[data-video-workflow-template="short-drama"]'));
    await click(q('[data-video-workflow-stage="assets"]'));
    expect(drafts.fillEmpty).toHaveBeenLastCalledWith("bot:bot-a:thread-a", expect.stringContaining("角色与素材"));
    expect(q('[data-workbench-ref="xyq-short-drama-skill"]')).not.toBeNull();
    expect(tokens()).toEqual(["/xyq-short-drama-skill"]);
    expect(storeMock.dispatch).not.toHaveBeenCalled();
  });

  it("stages the Jianying plugin and on Send grants its MCP allow-list before switching to the bot chat", async () => {
    await mount();
    await click(q('[data-video-workflow-app="jianying"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringMatching(/Jianying drafts|剪映草稿/));
    expect(q('[data-workbench-ref="jianying"]')?.getAttribute("data-workbench-ref-kind")).toBe("plugin");
    expect(tokens()).toEqual(["#jianying"]);
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    await click(q("[data-test-send]"));
    expect(storeMock.dispatch.mock.calls.map((call) => call[0])).toEqual([
      { type: "updateBot", botId: "bot-a", patch: { mcpServers: ["fetch", "jianying"] } },
      { type: "select", id: "bot-a" },
    ]);
    expect(qa("[data-workbench-ref]")).toEqual([]);
  });

  it("stages the canvas CLI install prompt from the pro apps row and links to the video assembly workbench", async () => {
    await mount();
    await click(q('[data-video-workflow-app="canvas-cli"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("即梦 CLI"));
    expect(qa("[data-workbench-ref]")).toEqual([]);
    await click(q("[data-video-assembly-link]"));
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "showVideoAssembly" });
  });

  it("opens a recent project's task thread and reports one whose assistant is gone", async () => {
    api.listVideoWorkflowProjects.mockResolvedValue([PROJECT, { ...PROJECT, id: "gone/thread-x/demo", botId: "gone", threadId: "thread-x", title: "Gone" }]);
    await mount();
    expect(q('[data-video-workflow-recent-item="bot-a/thread-a/launch-teaser"]')?.textContent).toContain("Launch teaser");
    await click(q('[data-video-workflow-recent-item="bot-a/thread-a/launch-teaser"]'));
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "bot-a", threadId: "thread-a" });
    storeMock.dispatch.mockReset();
    await click(q('[data-video-workflow-recent-item="gone/thread-x/demo"]'));
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    expect(q("[data-workbench-notice]")).not.toBeNull();
  });

  it("shows an error with retry when the project list cannot be read", async () => {
    api.listVideoWorkflowProjects.mockReset().mockRejectedValueOnce(new Error("workspace offline")).mockResolvedValueOnce([]);
    await mount();
    expect(q("[data-video-workflow-recent-error]")?.textContent).toContain("workspace offline");
    await click(q("[data-video-workflow-recent-retry]"));
    expect(api.listVideoWorkflowProjects).toHaveBeenCalledTimes(2);
    expect(q("[data-video-workflow-recent-empty]")).not.toBeNull();
  });

  it("keeps the template usable with an unknown skill status when the skills lookup fails", async () => {
    api.skills.mockReset().mockRejectedValue(new Error("skills unavailable"));
    await mount();
    expect(q('[data-video-workflow-template="talking-head"]')?.getAttribute("data-video-workflow-skill-status")).toBe("unknown");
    await click(q('[data-video-workflow-template="talking-head"]'));
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", expect.stringContaining("口播"));
    expect(q('[data-workbench-ref="mxai-creative"]')).not.toBeNull();
    expect(storeMock.dispatch).not.toHaveBeenCalled();
  });
});
