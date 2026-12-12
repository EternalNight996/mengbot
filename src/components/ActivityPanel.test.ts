// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  bot: { id: "bot-1", name: "Rigel", threadId: "t-1", tasks: [] as Array<{ threadId: string }>, activity: "idle" as string | undefined },
  listen: null as null | ((frame: unknown) => void),
  dispatch: vi.fn(),
}));

vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: {}, dispatch: fx.dispatch }),
}));
vi.mock("@/components/DesktopCapabilities", () => ({ useCaptionChrome: () => ({ dragProps: {} }) }));
vi.mock("@/lib/activity-focus", () => ({ useActivityFocus: () => null }));
vi.mock("@/lib/live-events", () => ({
  listenLiveFrames: (listener: { onFrame: (frame: unknown) => void }) => {
    fx.listen = listener.onFrame;
    return () => { fx.listen = null; };
  },
}));

const { ActivityPanel } = await import("./ActivityPanel");

let host: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

const rows = (n: number) => ({
  rows: Array.from({ length: n }, (_, index) => ({
    at: "2026-11-23T02:0" + index + ":00.000Z",
    threadId: "t-1",
    tool: "Bash",
    label: "Ran a command",
    outcome: "ran",
  })),
});

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchMock = vi.fn(async () => new Response(JSON.stringify(rows(1)), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const mount = () => flushSync(() => root.render(createElement(ActivityPanel, { bot: fx.bot as never })));

describe("the activity panel freshness", () => {
  it("loads once, then keeps polling while the bot is working", async () => {
    fx.bot.activity = "working";
    mount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(4_100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4_100);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stops polling when the bot is idle, so a still panel costs nothing", async () => {
    fx.bot.activity = "idle";
    mount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(12_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reloads when a tool starts, not only when it finishes", async () => {
    fx.bot.activity = "idle";
    mount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // A running tool is a row in its own right: the panel must show it before the call completes.
    flushSync(() => fx.listen?.({ kind: "runtime", event: { type: "item.started", threadId: "t-1", itemType: "tool" } }));
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores frames from a thread this bot is not showing", async () => {
    fx.bot.activity = "idle";
    mount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    flushSync(() => fx.listen?.({ kind: "runtime", event: { type: "item.started", threadId: "someone-else", itemType: "tool" } }));
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
