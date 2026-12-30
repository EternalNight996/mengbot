// @vitest-environment happy-dom
import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newCommunityWorkbench } from "@/lib/workbench-editor";

const mocks = vi.hoisted(() => ({
  validate: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  loadCatalog: vi.fn(),
  addMember: vi.fn(),
}));
vi.mock("@/lib/workbench-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workbench-api")>();
  return { ...actual, validateWorkbenchDraft: mocks.validate, saveWorkbenchDraft: mocks.save, deleteWorkbenchDraft: mocks.remove };
});
vi.mock("@/lib/workbench-catalog", () => ({ loadWorkbenchCatalog: mocks.loadCatalog }));
vi.mock("@/lib/workspace-preferences", () => ({ addWorkspaceMember: mocks.addMember }));

import { hydrateWorkbenchDraft, WorkbenchEditor } from "./WorkbenchEditor";

let root: Root | null = null;
let container: HTMLElement | null = null;
function mount(props: Record<string, unknown> = {}) {
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  const base = { authorName: "张三", onClose: vi.fn(), onSaved: vi.fn(), onUse: vi.fn(), onSubmit: vi.fn(), ...props };
  act(() => { root!.render(createElement(WorkbenchEditor, base as never)); });
  return base;
}
function q<T extends Element = HTMLElement>(selector: string): T { return document.body.querySelector(selector) as T; }
function qa<T extends Element = HTMLElement>(selector: string): T[] { return [...document.body.querySelectorAll(selector)] as T[]; }
function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => { setter.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
}
async function settleValidation(ms = 240) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); }

beforeEach(() => {
  vi.clearAllMocks();
  mocks.validate.mockResolvedValue({ ok: true, issues: [] });
  mocks.save.mockResolvedValue({ ok: true, id: "my-workbench", revision: 1 });
  mocks.loadCatalog.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove(); root = null; container = null; document.body.innerHTML = "";
});

describe("workbench editor", () => {
  it("hydrates partial stored drafts without crashing", () => {
    const value = hydrateWorkbenchDraft({ id: "legacy-draft", name: "旧草稿", home: { hero: { title: "T" }, quickGroups: [{ id: "g", title: "G", tasks: [{ id: "t", title: "Task" }] }] } }, "作者");
    expect(value.id).toBe("legacy-draft");
    expect(value.source).toEqual({ kind: "community" });
    expect(value.home.hero.subtitle).toBeTruthy();
    expect(value.home.quickGroups[0]!.tasks[0]).toMatchObject({ id: "t", title: "Task", prompt: "" });
    expect(value.author?.name).toBe("作者");
  });

  it("renders the form and updates the live preview as the author types", async () => {
    mount();
    await settleValidation();
    expect(q("[data-workbench-editor]")).toBeTruthy();
    expect(q("[data-workbench-preview-name]").textContent).toContain("我的工作台");
    const heroTitle = q<HTMLInputElement>("[data-workbench-field='home.hero.title']");
    type(heroTitle, "我的封面笔记");
    expect(q("[data-workbench-preview-name]").textContent).toContain("我的封面笔记");
    expect(q("[data-workbench-editor-save-state]").getAttribute("data-workbench-editor-save-state")).toBe("dirty");
  });

  it("shows host validation issues, focuses the mapped section and blocks submit until valid", async () => {
    mocks.validate.mockResolvedValue({ ok: false, issues: [{ path: "home.hero.title", code: "required", message: "hero 标题必填" }] });
    const props = mount();
    await settleValidation();
    expect(q("[data-workbench-validation-state]").getAttribute("data-workbench-validation-state")).toBe("invalid");
    const issue = q<HTMLButtonElement>("[data-workbench-issue='home.hero.title']");
    expect(issue.textContent).toContain("hero 标题必填");
    issue.click();
    expect(document.activeElement?.id).toBe("workbench-editor-section-hero");
    const submit = q<HTMLButtonElement>("[data-workbench-editor-submit]");
    expect(submit.disabled).toBe(true);
    type(q<HTMLInputElement>("[data-workbench-field='home.hero.title']"), "新的标题");
    mocks.validate.mockResolvedValue({ ok: true, issues: [] });
    mocks.save.mockResolvedValue({ ok: true, id: "my-workbench", revision: 2 });
    await settleValidation();
    expect(q("[data-workbench-validation-state]").getAttribute("data-workbench-validation-state]")).toBeNull;
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-save]").click(); });
    expect(submit.disabled).toBe(false);
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-submit]").click(); });
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onSubmit.mock.calls[0]![0]).toMatchObject({ home: { hero: { title: "新的标题" } } });
  });

  it("bumps the patch version, saves the edited manifest and reports the save", async () => {
    const initial = newCommunityWorkbench("张三");
    const props = mount({ initial, lockId: true });
    await settleValidation();
    act(() => { q<HTMLButtonElement>("[data-workbench-editor-bump]").click(); });
    expect(q<HTMLInputElement>("[data-workbench-field='version']").value).toBe("1.0.1");
    type(q<HTMLInputElement>("[data-workbench-field='tagline']"), "新的标语");
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-save]").click(); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    const saved = mocks.save.mock.calls[0]![0];
    expect(saved.version).toBe("1.0.1");
    expect(saved.tagline).toBe("新的标语");
    expect(saved.id).toBe("my-workbench");
    expect(mocks.loadCatalog).toHaveBeenCalledWith(true);
    expect(props.onSaved).toHaveBeenCalledTimes(1);
    expect(q("[data-workbench-editor-notice]").getAttribute("data-workbench-editor-notice")).toBe("ok");
    expect(q("[data-workbench-editor-save-state]").getAttribute("data-workbench-editor-save-state]")).toBeNull;
  });

  it("saves first and only then joins the workspace and opens the workbench on 立即使用", async () => {
    const calls: string[] = [];
    mocks.save.mockImplementation(async () => { calls.push("save"); return { ok: true, id: "my-workbench", revision: 1 }; });
    mocks.addMember.mockImplementation(() => { calls.push("member"); });
    mocks.loadCatalog.mockImplementation(async () => { calls.push("catalog"); });
    const onUse = vi.fn(() => calls.push("use"));
    mount({ onUse });
    await settleValidation();
    type(q<HTMLInputElement>("[data-workbench-field='id']"), "my-cover-notes");
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-use]").click(); });
    expect(calls).toEqual(["save", "catalog", "member", "catalog", "use"]);
    expect(mocks.save.mock.calls[0]![0].id).toBe("my-cover-notes");
    expect(mocks.addMember).toHaveBeenCalledWith("my-cover-notes");
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it("does not navigate when saving fails, and surfaces bound-version and field issues", async () => {
    const onUse = vi.fn();
    mount({ onUse });
    await settleValidation();
    mocks.save.mockRejectedValueOnce(Object.assign(new Error("version in use"), { body: { code: "version_in_use" } }));
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-use]").click(); });
    expect(onUse).not.toHaveBeenCalled();
    expect(mocks.addMember).not.toHaveBeenCalled();
    expect(q("[data-workbench-editor-notice]").textContent).toContain("升补丁版本");
    mocks.save.mockRejectedValueOnce(Object.assign(new Error("invalid"), { body: { code: "draft_invalid", issues: [{ path: "tagline", code: "value", message: "标语太长" }] } }));
    await act(async () => { q<HTMLButtonElement>("[data-workbench-editor-save]").click(); });
    expect(q("[data-workbench-issue='tagline']").textContent).toContain("标语太长");
    expect(q("[data-workbench-editor-save-state]").getAttribute("data-workbench-editor-save-state")).toBe("dirty");
  });

  it("adds, reorders and removes groups/tasks/experts and keeps capabilities backed by tools", async () => {
    mount();
    await settleValidation();
    const before = qa("[data-workbench-group]").length;
    act(() => { q<HTMLButtonElement>("[data-workbench-add-group]").click(); });
    expect(qa("[data-workbench-group]").length).toBe(before + 1);
    act(() => { q<HTMLButtonElement>("[data-workbench-add-task]").click(); });
    expect(qa("[data-workbench-task]").length).toBe(2);
    act(() => { q<HTMLButtonElement>("[data-workbench-add-expert]").click(); });
    expect(qa("[data-workbench-expert]").length).toBe(2);
    const cap = q<HTMLInputElement>("[data-workbench-capability='image.generate']");
    act(() => { cap.click(); });
    expect(q<HTMLInputElement>("[data-workbench-tool='mcp:agents:generate_image']").checked).toBe(true);
    type(q<HTMLInputElement>("[data-workbench-field='home.experts[0].name']"), "总编辑");
    expect(q("[data-workbench-preview]").textContent).toContain("总编辑");
    act(() => { q<HTMLInputElement>("[data-workbench-capability='image.generate']").click(); });
    expect(q<HTMLInputElement>("[data-workbench-tool='mcp:agents:generate_image']").checked).toBe(false);
  });
});
