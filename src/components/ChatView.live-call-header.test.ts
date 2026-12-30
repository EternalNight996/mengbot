// The chat's live-call bar is handed to Composer as its topSlot: under the draft previews, on the input shell.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";
import { endCall } from "@/lib/call";
import { restoreComposerDraft } from "@/lib/drafts";
import { configureLiveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { dispatch: vi.fn(), state: null as Partial<AppState> | null };
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, ...fixture.state }, dispatch: fixture.dispatch }) };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => false, setAdvancedMode: vi.fn() }));
vi.mock("@/lib/run-card-preferences", () => ({ useShowRunCard: () => false }));
vi.mock("@/lib/cloud-guest", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/cloud-guest")>(), useReactor: () => "user" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => createElement("span", { "data-test-model-control": true }) }));
vi.mock("./ApprovalModeSelector", () => ({ ApprovalModeSelector: () => createElement("span", { "data-test-approval-control": true }) }));

const { ChatView } = await import("./ChatView");

const bot: Bot = {
  id: "bot", threadId: "t1", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "test", model: "profile-default" },
};
const draftId = `bot:${bot.id}:${bot.threadId}`;
const startConnecting = () => {
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
  void startLiveCall({ botId: bot.id, threadId: bot.threadId });
};
const barAt = (markup: string) => {
  const labelAt = markup.indexOf('aria-label="Live with Pepper');
  expect(labelAt).toBeGreaterThan(-1);
  return markup.lastIndexOf("<div", labelAt);
};
const barTag = (markup: string) => {
  const at = barAt(markup);
  expect(at).toBeGreaterThan(-1);
  return /^<div role="region"[^>]* class="([^"]+)"/.exec(markup.slice(at))![1]!.split(" ");
};

afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  resetLiveMedia();
  endCall();
  fixture.state = null;
  restoreComposerDraft(draftId, { text: "", attachments: [] });
  vi.clearAllMocks();
});

describe("ChatView's live-call header placement", () => {
  it("passes the attached LiveCallBar to Composer below the draft attachments and above the input shell", () => {
    restoreComposerDraft(draftId, {
      text: "check this file",
      attachments: [{ kind: "file", id: "f1", path: "C:\\docs\\spec.pdf", name: "spec.pdf", size: 2048 }],
    });
    startConnecting();
    const markup = renderToStaticMarkup(createElement(ChatView, { bot }));
    const attachmentAt = markup.indexOf("spec.pdf");
    const regionAt = barAt(markup);
    const shellAt = markup.indexOf('data-tour="composer"');
    expect(attachmentAt).toBeGreaterThan(-1);
    expect(shellAt).toBeGreaterThan(-1);
    // Draft attachments first, then the call header, then the input shell.
    expect(regionAt).toBeGreaterThan(attachmentAt);
    expect(shellAt).toBeGreaterThan(regionAt);
    const classes = barTag(markup);
    expect(classes).toEqual(expect.arrayContaining(["z-20", "-mb-1.5", "w-full", "rounded-2xl", "bg-panel", "border-success/40"]));
    expect(classes).not.toContain("mx-5");
    expect(markup.slice(regionAt)).toContain('aria-label="Live with Pepper"');
    expect(markup.slice(regionAt)).toContain("Live with Pepper · Connecting…");
    expect(markup.slice(regionAt)).toContain('aria-label="Hang up"');
  });

  it("keeps the standalone LiveCallBar when this conversation cannot be written in", () => {
    fixture.state = {};
    startConnecting();
    const markup = renderToStaticMarkup(createElement(ChatView, { bot: { ...bot, yourAccess: "view" } }));
    expect(markup).toContain("Live with Pepper · Connecting…");
    expect(markup).not.toContain('data-tour="composer"');
    const classes = barTag(markup);
    expect(classes).toEqual(expect.arrayContaining(["mx-5", "mb-2"]));
    expect(classes).not.toContain("-mb-1.5");
  });
});
