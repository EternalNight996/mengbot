import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.fn();
vi.mock("@/state/store", () => ({ api: (...args: unknown[]) => api(...args), useStore: () => ({ state: {} }) }));

describe("站内弹窗", () => {
  beforeEach(() => { api.mockReset(); (globalThis as { window?: unknown }).window = { setInterval: () => 0, clearInterval: () => undefined }; });

  it("把第一条渲染成通知卡：标题与正文都在", async () => {
    const { InboxPopup } = await import("./InboxPopup");
    const html = renderToStaticMarkup(InboxPopup({
      items: [{ id: "1", title: "订阅 3 天后到期", body: "续费可保留历史", sender: "007" }],
      onDismiss: () => undefined,
    }));
    expect(html).toContain("订阅 3 天后到期");
    expect(html).toContain("续费可保留历史");
  });

  it("没有消息时什么都不渲染", async () => {
    const { InboxPopup } = await import("./InboxPopup");
    expect(renderToStaticMarkup(InboxPopup({ items: [], onDismiss: () => undefined }))).toBe("");
  });

  it("桌面端标记已读走主进程，令牌不进页面", async () => {
    const read = vi.fn(async () => ({ ok: true, updated: 1 }));
    (globalThis as { window?: unknown }).window = { ogb: { inbox: { load: async () => ({ items: [] }), read } } };
    const { markInboxRead } = await import("./InboxPopup");
    markInboxRead("1");
    expect(read).toHaveBeenCalledWith(["1"]);
    expect(api).not.toHaveBeenCalled();
  });

  it("没有桌面桥时退回本机中转", async () => {
    api.mockResolvedValue({ ok: true, updated: 1 });
    (globalThis as { window?: unknown }).window = { setInterval: () => 0, clearInterval: () => undefined };
    const { markInboxRead } = await import("./InboxPopup");
    markInboxRead("2");
    expect(api).toHaveBeenCalledWith("/api/inbox/read", expect.objectContaining({ method: "POST" }));
  });
});