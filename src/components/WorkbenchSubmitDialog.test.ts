// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { newCommunityWorkbench } from "@/lib/workbench-editor";

const validate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/workbench-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workbench-api")>();
  return { ...actual, validateWorkbenchDraft: validate };
});
import { WorkbenchSubmitDialog } from "./WorkbenchSubmitDialog";

let root: Root | null = null; let container: HTMLElement | null = null;
let bridge: { submitWorkbenchItem: ReturnType<typeof vi.fn>; workbenchSubmissions: ReturnType<typeof vi.fn> };
function mount(props: Record<string, unknown>) {
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  act(() => { root!.render(createElement(WorkbenchSubmitDialog, props as never)); });
  return props;
}
const q = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector(selector) as T | null;
const qa = <T extends Element = HTMLElement>(selector: string) => [...document.body.querySelectorAll(selector)] as T[];
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function flush(ms = 20) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); }

beforeEach(() => {
  vi.clearAllMocks();
  validate.mockResolvedValue({ ok: true, issues: [] });
  bridge = { submitWorkbenchItem: vi.fn().mockResolvedValue({ outcome: "submitted", id: "sb_abc123" }), workbenchSubmissions: vi.fn().mockResolvedValue({ outcome: "ok", submissions: [] }) };
  (window as unknown as { ogb?: unknown }).ogb = { cloudAccount: bridge };
});
afterEach(() => {
  act(() => root?.unmount()); container?.remove(); root = null; container = null; document.body.innerHTML = "";
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("workbench submit dialog", () => {
  it("shows the host validation checklist and only then reveals the market listing form", async () => {
    const manifest = newCommunityWorkbench("张三");
    mount({ manifest, onClose: vi.fn() });
    await flush();
    expect(q("[data-workbench-submit-step='1']")?.textContent).toContain("通过");
    expect(q("[data-workbench-submit-step='1']")?.textContent).toContain("v1.0.0");
    expect(q("[data-workbench-submit-step='2']")).toBeNull();
    act(() => { q<HTMLButtonElement>("[data-workbench-submit-next]")!.click(); });
    expect(q("[data-workbench-submit-step='2']")).toBeTruthy();
    expect(q<HTMLInputElement>("[data-workbench-listing='title']")!.value).toBe(manifest.name);
    expect(q<HTMLTextAreaElement>("[data-workbench-listing='summary']")!.value).toBe(manifest.tagline);
  });

  it("blocks an invalid manifest and lists the host issues", async () => {
    validate.mockResolvedValue({ ok: false, issues: [{ path: "home.quickGroups", code: "limit", message: "至少一个任务" }] });
    mount({ manifest: newCommunityWorkbench("张三"), onClose: vi.fn() });
    await flush();
    expect(q("[data-workbench-submit-step='1']")?.textContent).toContain("至少一个任务");
    expect(q<HTMLButtonElement>("[data-workbench-submit-next]")!.disabled).toBe(true);
  });

  it("submits the built workbench item through the Electron bridge and shows the pending submission", async () => {
    const manifest = newCommunityWorkbench("张三");
    bridge.workbenchSubmissions.mockResolvedValue({ outcome: "ok", submissions: [{ id: "sb_abc123", status: "pending_review", kind: "workbench", title: "我的封面笔记", manifest }] });
    const props = mount({ manifest, onClose: vi.fn() });
    await flush();
    act(() => { q<HTMLButtonElement>("[data-workbench-submit-next]")!.click(); });
    type(q<HTMLInputElement>("[data-workbench-listing='title']")!, "我的封面笔记");
    type(q<HTMLInputElement>("[data-workbench-listing='category']")!, "内容创作");
    type(q<HTMLInputElement>("[data-workbench-listing='tags']")!, "封面, 选题, 封面");
    type(q<HTMLTextAreaElement>("[data-workbench-listing='detail']")!, "这是一份完整的工作台使用说明。");
    await act(async () => { q<HTMLButtonElement>("[data-workbench-submit-send]")!.click(); });
    expect(bridge.submitWorkbenchItem).toHaveBeenCalledTimes(1);
    const sent = bridge.submitWorkbenchItem.mock.calls[0]![0];
    expect(sent).toMatchObject({ kind: "workbench", title: "我的封面笔记", category: "内容创作", tags: ["封面", "选题"], body: "这是一份完整的工作台使用说明。" });
    expect(sent.manifest).toMatchObject({ formatVersion: 2, source: { kind: "community" }, author: { name: "张三" } });
    await flush();
    expect(q("[data-workbench-my-item]")?.getAttribute("data-workbench-my-status")).toBe("pending");
    expect(document.body.textContent).toContain("已提交投稿");
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("never calls the bridge with incomplete market listing and surfaces bridge failures", async () => {
    const manifest = newCommunityWorkbench("张三");
    mount({ manifest, onClose: vi.fn() });
    await flush();
    act(() => { q<HTMLButtonElement>("[data-workbench-submit-next]")!.click(); });
    await act(async () => { q<HTMLButtonElement>("[data-workbench-submit-send]")!.click(); });
    expect(bridge.submitWorkbenchItem).not.toHaveBeenCalled();
    expect(q("[data-workbench-submit-error]")?.textContent).toContain("分类");
    type(q<HTMLInputElement>("[data-workbench-listing='category']")!, "内容创作");
    type(q<HTMLTextAreaElement>("[data-workbench-listing='detail']")!, "这是一份完整的工作台使用说明。");
    bridge.submitWorkbenchItem.mockResolvedValueOnce({ outcome: "unconfigured", message: "商城后台尚未配置工作台投稿通道。" });
    await act(async () => { q<HTMLButtonElement>("[data-workbench-submit-send]")!.click(); });
    expect(q("[data-workbench-submit-error]")?.textContent).toContain("尚未配置");
    bridge.submitWorkbenchItem.mockResolvedValueOnce({ outcome: "duplicate", message: "这个工作台版本已经在审核中" });
    await act(async () => { q<HTMLButtonElement>("[data-workbench-submit-send]")!.click(); });
    expect(q("[data-workbench-submit-error]")?.textContent).toContain("已经在审核中");
  });

  it("lists my submissions with approved/rejected status and reopens the editor for a rejected manifest", async () => {
    const manifest = newCommunityWorkbench("张三");
    bridge.workbenchSubmissions.mockResolvedValue({ outcome: "ok", submissions: [
      { id: "sb_1", status: "approved", kind: "workbench", title: "已通过的", added: { version: "1.2.0" }, manifest },
      { id: "sb_2", status: "rejected", kind: "workbench", title: "被驳回的", rejectReason: "任务卡提示词需要更具体", manifest: { ...manifest, version: "1.1.0" } },
      { id: "other", status: "pending", kind: "skills", title: "别的类型" },
    ] });
    const onEditManifest = vi.fn();
    mount({ manifest: null, onClose: vi.fn(), onEditManifest });
    await flush();
    const items = qa("[data-workbench-my-item]");
    expect(items).toHaveLength(2);
    expect(items[0]!.getAttribute("data-workbench-my-status")).toBe("approved");
    expect(items[0]!.textContent).toContain("已上架 v1.2.0");
    expect(items[1]!.getAttribute("data-workbench-my-status")).toBe("rejected");
    expect(items[1]!.textContent).toContain("任务卡提示词需要更具体");
    act(() => { q<HTMLButtonElement>("[data-workbench-my-resubmit]")!.click(); });
    expect(onEditManifest).toHaveBeenCalledTimes(1);
    expect(onEditManifest.mock.calls[0]![0]).toMatchObject({ id: manifest.id, version: "1.1.0" });
  });

  it("reports sign-in loss and unconfigured channel when reading my submissions", async () => {
    bridge.workbenchSubmissions.mockResolvedValueOnce({ outcome: "signed-out" });
    mount({ manifest: null, onClose: vi.fn() });
    await flush();
    expect(document.body.textContent).toContain("登录已失效");
    bridge.workbenchSubmissions.mockResolvedValueOnce({ outcome: "unconfigured", message: "商城后台尚未配置工作台投稿通道。" });
    await act(async () => { q<HTMLButtonElement>("[data-workbench-mine-refresh]")!.click(); });
    await flush();
    expect(document.body.textContent).toContain("尚未配置工作台投稿通道");
  });
});
