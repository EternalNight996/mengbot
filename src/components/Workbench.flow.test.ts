// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentDraftText, replaceComposerDraftText } from "@/lib/drafts";
import { readWorkbenchEnvelope, stripWorkbenchEnvelope } from "../../shared/workbench/index.ts";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: {} as Record<string, unknown>,
}));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));

import { setWorkbenchEnabled, workbenchDraftId } from "@/lib/workbench-host";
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

function click(element: Element | null): void {
  expect(element, "control under test is rendered").not.toBeNull();
  act(() => {
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function setHome(botId: string, threadId: string): void {
  fixture.state = {
    workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO },
    bots: [{ id: botId, threadId }],
    deletingBots: {},
    selectedId: botId,
    workbenchSession: null,
  };
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  setWorkbenchEnabled(SHORT_VIDEO, true);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  for (const container of containers.splice(0)) container.remove();
  document.body.innerHTML = "";
});

describe("workbench task flow through real composer drafts", () => {
  it("opens the official workbench home with two honest task groups and no fake production controls", () => {
    setHome("flow-gallery-bot", "flow-gallery-thread");
    mount(createElement(WorkbenchPage));
    expect(document.querySelectorAll("[data-workbench-group]").length).toBe(2);
    expect(document.querySelectorAll("[data-workbench-task]").length).toBe(5);
    expect(document.querySelectorAll("[data-workbench-capabilities] > div > div").length).toBe(5);
    expect(document.querySelectorAll("[data-workbench-experts] > div > div").length).toBe(3);
    expect(document.querySelector("[data-workbench-projects]")?.textContent ?? "").not.toHaveLength(0);
    expect(document.querySelector("[data-workbench-boundary]")?.textContent ?? "").not.toHaveLength(0);
    expect(document.querySelector("[data-workbench-task]:disabled")).toBeNull();
  });

  it("seeds the selected assistant's draft from a task card, keeps typed text, and shows the live session bar", () => {
    const botId = "flow-bot";
    const threadId = "flow-thread";
    const draftId = workbenchDraftId(botId, threadId);
    setHome(botId, threadId);
    expect(replaceComposerDraftText(draftId, "我自己写的开头")).toBe(true);
    mount(createElement(WorkbenchPage));
    click(document.querySelector('[data-workbench-task="script"]'));

    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    const action = fixture.dispatch.mock.calls[0]![0];
    expect(action).toMatchObject({ type: "openWorkbenchTask", botId, threadId, context: { workbenchId: SHORT_VIDEO, taskId: "script", roleId: "director", tools: [] } });
    const seeded = currentDraftText(draftId);
    expect(seeded).toContain("我自己写的开头");
    expect(readWorkbenchEnvelope(seeded)?.meta).toMatchObject({ workbenchId: SHORT_VIDEO, taskId: "script", roleId: "director", tools: [] });

    mount(createElement(WorkbenchSessionBar, { bot: { id: botId, threadId } }));
    const bar = document.querySelector('[data-workbench-session="official-short-video"]');
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toContain("Role: Director");
    expect(bar!.textContent).toContain("No tools needed");
    const remove = bar!.querySelector("button");
    click(remove);

    const remaining = currentDraftText(draftId);
    expect(remaining).not.toContain("mengbot-workbench");
    expect(remaining).toContain("我自己写的开头");
    expect(remaining).toBe(stripWorkbenchEnvelope(seeded));
    expect(document.querySelector("[data-workbench-session]")).toBeNull();
  });

  it("replaces old guidance when another task is launched, preserving only the person's own text", () => {
    const botId = "flow-relaunch-bot";
    const threadId = "flow-relaunch-thread";
    const draftId = workbenchDraftId(botId, threadId);
    setHome(botId, threadId);
    expect(replaceComposerDraftText(draftId, "保留这段")).toBe(true);
    mount(createElement(WorkbenchPage));
    click(document.querySelector('[data-workbench-task="script"]'));
    const first = currentDraftText(draftId);
    click(document.querySelector('[data-workbench-task="voiceover"]'));
    const second = currentDraftText(draftId);

    expect(second).not.toBe(first);
    expect(second.match(/<!-- mengbot-workbench /g)?.length).toBe(1);
    expect(readWorkbenchEnvelope(second)?.meta).toMatchObject({ workbenchId: SHORT_VIDEO, taskId: "voiceover", roleId: "voice-director", tools: ["mcp:agents:send_voice_note"] });
    expect(second.match(/保留这段/g)?.length).toBe(1);
    expect(second).not.toContain(stripWorkbenchEnvelope(first).trim());
  });

  it("refuses to launch while the official workbench is switched off and leaves every draft untouched", () => {
    const botId = "flow-toggle-bot";
    const threadId = "flow-toggle-thread";
    const draftId = workbenchDraftId(botId, threadId);
    setHome(botId, threadId);
    setWorkbenchEnabled(SHORT_VIDEO, false);
    mount(createElement(WorkbenchPage));
    expect(document.querySelector("[data-workbench-task]:disabled")).not.toBeNull();
    click(document.querySelector('[data-workbench-task="script"]'));
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(currentDraftText(draftId)).toBe("");
  });
});
