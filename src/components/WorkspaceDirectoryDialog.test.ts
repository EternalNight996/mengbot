// @vitest-environment happy-dom
// Workspace dialogues: choosing a real folder, naming it, admin gating, and inheriting the folder of a workspace.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ dispatch: vi.fn(), admin: true as boolean | null, pick: vi.fn() }));
vi.mock("@/state/store", () => ({ useStore: () => ({ dispatch: fx.dispatch }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fx.admin }));

import { BotProjectDialog } from "./BotProjects";
import { NewTaskFolderDialog } from "./NewTaskFolderDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let hostEl: HTMLDivElement;
let root: Root;
async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
async function mount(element: ReturnType<typeof createElement>): Promise<void> {
  await act(async () => { root.render(element); });
  await flush();
}
const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
async function setInput(element: HTMLInputElement | null, value: string): Promise<void> {
  expect(element).toBeTruthy();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => { setter!.call(element, value); element!.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function pickFolder(): Promise<void> {
  await act(async () => { q<HTMLButtonElement>("[data-folder-cwd-pick]")!.click(); await Promise.resolve(); });
  await flush();
}
async function submitForm(): Promise<void> {
  await act(async () => { q("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  fx.admin = true;
  (window as { ogb?: unknown }).ogb = { pickFolder: fx.pick };
  hostEl = document.body.appendChild(document.createElement("div"));
  root = createRoot(hostEl);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  hostEl.remove();
  delete (window as { ogb?: unknown }).ogb;
});

const BOT = { id: "bot-1", name: "Meng", threadId: "thread-1" } as never;

describe("add workspace dialogue", () => {
  it("picks a folder, suggests its name, and creates the workspace bound to that folder", async () => {
    fx.pick.mockResolvedValue("E:\\Projects\\demo-app");
    await mount(createElement(BotProjectDialog, { bot: BOT, onClose: vi.fn() }));
    await pickFolder();
    expect(fx.pick).toHaveBeenCalledWith(undefined);
    expect(q<HTMLInputElement>("[data-folder-cwd-input]")?.value).toBe("E:\\Projects\\demo-app");
    expect(q<HTMLInputElement>("[data-folder-name-input]")?.value).toBe("demo-app");
    await submitForm();
    expect(fx.dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "createProject", botId: "bot-1", name: "demo-app", cwd: "E:\\Projects\\demo-app",
    }));
  });

  it("keeps a manually typed name when the folder changes, and lets a cancellation keep the field", async () => {
    fx.pick.mockResolvedValueOnce(null).mockResolvedValueOnce("D:\\Work\\site");
    await mount(createElement(BotProjectDialog, { bot: BOT, onClose: vi.fn() }));
    await pickFolder();
    expect(q<HTMLInputElement>("[data-folder-cwd-input]")?.value).toBe("");
    await setInput(q<HTMLInputElement>("[data-folder-name-input]"), "My site");
    await pickFolder();
    expect(q<HTMLInputElement>("[data-folder-cwd-input]")?.value).toBe("D:\\Work\\site");
    expect(q<HTMLInputElement>("[data-folder-name-input]")?.value).toBe("My site");
  });

  it("keeps grouping-only workspaces and hides folder picking from non-admins", async () => {
    fx.admin = false;
    await mount(createElement(BotProjectDialog, { bot: BOT, onClose: vi.fn() }));
    expect(q("[data-folder-cwd-pick]")).toBeNull();
    expect(q<HTMLInputElement>("[data-folder-cwd-input]")?.disabled).toBe(true);
    await setInput(q<HTMLInputElement>("[data-folder-name-input]"), "Research");
    await submitForm();
    expect(fx.dispatch).toHaveBeenCalledTimes(1);
    const action = fx.dispatch.mock.calls[0]![0] as Record<string, unknown>;
    expect(action).toMatchObject({ type: "createProject", botId: "bot-1", name: "Research" });
    expect(action).not.toHaveProperty("cwd");
  });

  it("clears a workspace folder on edit without touching the folder", async () => {
    const onClose = vi.fn();
    await mount(createElement(BotProjectDialog, { bot: BOT, project: { id: "p1", name: "Site", cwd: "E:\\Work\\site" }, onClose }));
    expect(q<HTMLInputElement>("[data-folder-cwd-input]")?.value).toBe("E:\\Work\\site");
    await setInput(q<HTMLInputElement>("[data-folder-cwd-input]"), "");
    await submitForm();
    expect(fx.dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "updateProject", botId: "bot-1", projectId: "p1", patch: { name: "Site", emoji: null, cwd: null },
    }));
  });
});

describe("new conversation working-folder dialogue", () => {
  it("prefills the current workspace folder and can pick another one before creating the conversation", async () => {
    const bot = {
      id: "bot-1", name: "Meng", cwd: "E:\\BotDefault", threadId: "thread-1",
      tasks: [{ threadId: "thread-1", projectId: "p1" }],
      projects: [{ id: "p1", name: "Alpha", cwd: "E:\\Projects\\alpha" }],
    } as never;
    fx.pick.mockResolvedValue("E:\\Projects\\beta");
    await mount(createElement(NewTaskFolderDialog, { bot, onClose: vi.fn() }));
    const input = q<HTMLInputElement>("#new-task-folder-path");
    expect(input?.value).toBe("E:\\Projects\\alpha");
    await act(async () => { q<HTMLButtonElement>("[data-task-folder-pick]")!.click(); await Promise.resolve(); });
    await flush();
    expect(fx.pick).toHaveBeenCalledWith("E:\\Projects\\alpha");
    expect(q<HTMLInputElement>("#new-task-folder-path")?.value).toBe("E:\\Projects\\beta");
    await submitForm();
    expect(fx.dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: "newTask", botId: "bot-1", projectId: "p1", cwd: "E:\\Projects\\beta",
    }));
  });

  it("falls back to the bot folder when the current workspace has no folder and hides the picker without the bridge", async () => {
    delete (window as { ogb?: unknown }).ogb;
    const bot = {
      id: "bot-1", name: "Meng", cwd: "E:\\BotDefault", threadId: "thread-1",
      tasks: [{ threadId: "thread-1", projectId: "p1" }],
      projects: [{ id: "p1", name: "Grouping only" }],
    } as never;
    await mount(createElement(NewTaskFolderDialog, { bot, onClose: vi.fn() }));
    expect(q<HTMLInputElement>("#new-task-folder-path")?.value).toBe("E:\\BotDefault");
    expect(q("[data-task-folder-pick]")).toBeNull();
  });
});
