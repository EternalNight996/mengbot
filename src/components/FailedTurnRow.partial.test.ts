import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstanceInfo, Message } from "@/state/store";
import { failedTurnTool } from "../../shared/failed-turn";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { dispatch: vi.fn() };
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: {}, instances: [] as InstanceInfo[], bots: [] }, dispatch: fixture.dispatch, refreshInstances: vi.fn(), refreshModels: vi.fn() }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" }, localComputer: { available: true } }, ready: true }),
  useCaptionChrome: () => ({}),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => null }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const { FailedTurnRow } = await import("./ChatView");
const { activityPreview } = await import("@/lib/failed-turn");
const cause = "Stopped because the tool call “read_file” failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const show = (tool: NonNullable<Message["tool"]>) => renderToStaticMarkup(createElement(FailedTurnRow, { tool, engine: undefined, onRetry: vi.fn() }));

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

describe("a turn whose reply came back but a step failed", () => {
  it("reads as a compact amber timeline card, partly done and not as a broken turn", () => {
    const html = show(failedTurnTool(cause, { terminal: true, partial: true }));
    // The old orange text block is gone: a timeline card carries the status, real tool name, progress and count.
    expect(html).not.toContain("Partly done. The reply came back, but a step didn&#x27;t work");
    expect(html).not.toContain("<details");
    expect(html).toContain('data-testid="turn-timeline"');
    expect(html).toContain('data-status="partial"');
    expect(html).toMatch(/data-testid="turn-timeline"[^>]*class="[^"]*\brounded-xl\b[^"]*\bbg-card\b/);
    expect(html).toContain("lucide-circle-alert");
    expect(html).not.toContain("lucide-circle-x");
    expect(html).not.toContain("lucide-triangle-alert");
    expect(html).toContain("Partly done</span>");
    expect(html).toContain("Read a file");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain('aria-valuetext="1 step didn&#x27;t finish"');
    // Collapsed: the cause and Retry wait inside the opened timeline, not in a permanent orange paragraph.
    expect(html).not.toContain("data-testid=\"turn-timeline-detail\"");
    expect(html).not.toContain('data-testid="turn-timeline-retry"');
  });

  it("is still the red failure row when the turn did not finish", () => {
    const html = show(failedTurnTool(cause, { terminal: true }));
    expect(html).toContain("danger");
    expect(html).not.toContain("Partly done");
  });

  it("says partly done in the chat list preview too", () => {
    expect(activityPreview(failedTurnTool(cause, { partial: true }), undefined)).toBe("Partly done: a step didn't work");
    expect(activityPreview(failedTurnTool(cause), undefined)).not.toContain("Partly done");
  });
});
