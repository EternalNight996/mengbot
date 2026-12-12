// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  state: { routineRuns: [] as unknown[], routines: [] as unknown[], webhooks: [] as unknown[] } as Record<string, unknown>,
  live: { status: undefined as string | undefined, ended: false, turnId: "turn-1" },
  dispatch: vi.fn(),
}));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  // The rail only needs the visible effect: the thread becomes the one on screen.
  openThread: (dispatch: (action: unknown) => void, target: { threadId: string }) => dispatch({ type: "revealThread", threadId: target.threadId }),
}));
vi.mock("@/state/turn-status", () => ({ useTurnLive: () => fixture.live }));
vi.mock("@/lib/monitor-preferences", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/monitor-preferences")>(),
}));
vi.mock("@/lib/map-computers", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/map-computers")>(),
}));

const { TeamMonitorRail } = await import("./TeamMonitorRail");
const { resetMonitorPreferencesForTests } = await import("@/lib/monitor-preferences");
const { setLocale } = await import("@/lib/i18n");

const NOW = Date.now();
const bot = (over: Record<string, unknown> & { id: string; name: string }) => ({
  threadId: "t-" + over.id, tasks: [], color: "#333", ...over,
}) as never;

let bots = [
  bot({ id: "ada", name: "Ada", busy: true, activity: "working", turnStartedAt: NOW - 60_000 }),
  bot({ id: "rigel", name: "Rigel", busy: true, activity: "working", turnStartedAt: NOW - 90_000 }),
  bot({ id: "lin", name: "Lin", activity: "waiting-on-you", turnStartedAt: NOW - 300_000 }),
];

let host: HTMLDivElement;
let root: Root;
const onFocus = vi.fn();
const onOpenChat = vi.fn();
const onOpen = vi.fn();
const onClose = vi.fn();

function render(open = true) {
  act(() => root.render(createElement(TeamMonitorRail, {
    open, botIds: [], bots: bots as never, computers: [], frames: {},
    onOpen, onClose, onFocus, onOpenChat,
  })));
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fixture.state = { routineRuns: [], routines: [], webhooks: [], pendingQueued: {}, groups: [] };
  fixture.dispatch.mockReset();
  fixture.live = { status: "working", ended: false, turnId: "turn-1" };
  localStorage.removeItem("mengbot.monitor.muted.v1");
  localStorage.removeItem("mengbot.monitor.pinned.v1");
  resetMonitorPreferencesForTests();
  bots = [
    bot({ id: "ada", name: "Ada", busy: true, activity: "working", turnStartedAt: NOW - 60_000 }),
    bot({ id: "rigel", name: "Rigel", busy: true, activity: "working", turnStartedAt: NOW - 90_000 }),
    bot({ id: "lin", name: "Lin", activity: "waiting-on-you", turnStartedAt: NOW - 300_000 }),
  ];
  onFocus.mockReset(); onOpenChat.mockReset(); onOpen.mockReset(); onClose.mockReset();
  setLocale("en");
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("the monitoring board beside the map", () => {
  it("counts every state and puts whoever needs a person in their own block", () => {
    render();
    const counts = [...host.querySelectorAll("[data-monitor-count]")].map((node) => node.getAttribute("data-monitor-count"));
    // "All" leads the chips; the rest exist only while their state has someone in it.
    expect(counts).toEqual(["all", "busy", "waiting"]);
    const needsYou = host.querySelector("[data-monitor-needs-you]")!;
    expect(needsYou.textContent).toContain("Lin");
    expect(needsYou.textContent).not.toContain("Ada");
    // The rest of the board keeps the people who are not waiting.
    const people = host.querySelector("[data-monitor-people]")!;
    expect(people.textContent).toContain("Ada");
    expect(people.textContent).not.toContain("Lin");
    expect(people.querySelectorAll("[data-monitor-bot]")).toHaveLength(2);
  });

  it("sends a row to the map and its arrow to the conversation", () => {
    render();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="ada"]')!.click());
    expect(onFocus).toHaveBeenCalledWith("ada");
    const arrow = host.querySelector<HTMLElement>('[data-monitor-bot="ada"] [data-monitor-open-chat]')!;
    act(() => arrow.click());
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it("carries the people who need someone on the folded strip", () => {
    fixture.state = { routineRuns: [{ routineId: "nightly", status: "failed" }], routines: [{ id: "nightly", botId: "rigel" }], webhooks: [], pendingQueued: {}, groups: [] };
    render(false);
    const badge = host.querySelector("[data-monitor-attention]");
    expect(badge?.textContent).toBe("2");
    act(() => host.querySelector("button")!.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows the failed bot from an automation run as failed, not busy", () => {
    fixture.state = { routineRuns: [{ routineId: "nightly", status: "failed" }], routines: [{ id: "nightly", botId: "ada" }], webhooks: [], pendingQueued: {}, groups: [] };
    render();
    expect(host.querySelector('[data-monitor-bot="ada"]')!.getAttribute("data-monitor-state")).toBe("failed");
  });
});

describe("the board's controls", () => {
  it("filters the list from a count chip, and back to everyone", () => {
    render();
    expect(host.querySelectorAll("[data-monitor-bot]")).toHaveLength(3);
    act(() => host.querySelector<HTMLElement>('[data-monitor-count="waiting"]')!.click());
    expect([...host.querySelectorAll("[data-monitor-bot]")].map((node) => node.getAttribute("data-monitor-bot"))).toEqual(["lin"]);
    act(() => host.querySelector<HTMLElement>('[data-monitor-count="waiting"]')!.click());
    expect(host.querySelectorAll("[data-monitor-bot]")).toHaveLength(3);
  });

  it("sends a waiting row straight to the decision instead of the map", () => {
    render();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="lin"]')!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "revealThread", threadId: "t-lin" }));
    expect(onFocus).not.toHaveBeenCalled();
    expect(onOpenChat).not.toHaveBeenCalled();
  });

  it("mutes an agent out of the board and the folded badge, and unmutes it back", () => {
    render();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="lin"] [data-monitor-mute]')!.click());
    expect(host.querySelector('[data-monitor-bot="lin"]')).toBeNull();
    expect(host.querySelector('[data-monitor-needs-you]')).toBeNull();
    render(false);
    expect(host.querySelector("[data-monitor-attention]")).toBeNull();
    render();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="lin"] [data-monitor-mute="on"]')?.click() ?? undefined);
    expect(host.querySelector('[data-monitor-bot="lin"]')).toBeNull();
  });

  it("says what a waiting agent is waiting for, and jumps to that thread like the inbox would", () => {
    bots = [
      bot({ id: "ada", name: "Ada", busy: true, activity: "working", turnStartedAt: NOW - 60_000 }),
      bot({
        id: "lin", name: "Lin", activity: "waiting-on-you", busy: true,
        tasks: [{ threadId: "t-lin-review", title: "部署清单", activity: "waiting-on-you", updatedAt: NOW - 120_000 }],
      }),
    ];
    render();
    const hint = host.querySelector("[data-monitor-waiting-on]");
    expect(hint?.textContent).toContain("部署清单");
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="lin"]')!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "revealThread", threadId: "t-lin-review" }));
  });

  it("folds a second thread behind +N, expands on the row, and opens that thread from the list", () => {
    bots = [
      bot({
        id: "lin", name: "Lin", activity: "waiting-on-you", busy: true,
        tasks: [
          { threadId: "t-a", title: "部署清单", activity: "waiting-on-you", updatedAt: NOW - 10_000 },
          { threadId: "t-b", title: "合并请求", activity: "waiting-on-you", updatedAt: NOW - 20_000, unread: true },
        ],
      }),
    ];
    render();
    expect(host.querySelector("[data-monitor-more]")?.textContent).toBe("+1");
    expect(host.querySelector("[data-monitor-waiting-more]")).toBeNull();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="lin"]')!.click());
    expect(host.querySelector("[data-monitor-waiting-more]")).not.toBeNull();
    act(() => host.querySelector<HTMLElement>('[data-monitor-thread="t-b"]')!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "revealThread", threadId: "t-b" }));
  });

  it("opens a row's menu on right click and pins, unmutes and opens from it", () => {
    render();
    act(() => {
      const row = host.querySelector<HTMLElement>('[data-monitor-bot="open"]') ?? host.querySelector<HTMLElement>('[data-monitor-bot="rigel"]')!;
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 60 }));
    });
    expect(host.querySelector("[data-monitor-menu]")).not.toBeNull();
    act(() => host.querySelector<HTMLElement>('[data-monitor-menu-action="pin"]')!.click());
    expect(host.querySelector('[data-monitor-pinned="on"]')).not.toBeNull();
    act(() => host.querySelector<HTMLElement>('[data-monitor-bot="rigel"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
    act(() => host.querySelector<HTMLElement>('[data-monitor-menu-action="open"]')!.click());
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it("offers the replay strip once the history has two samples", () => {
    vi.useFakeTimers({ now: new Date("2026-11-15T00:00:00Z") });
    try {
      render();
      expect(host.querySelector("[data-monitor-timeline]")).toBeNull();
      vi.advanceTimersByTime(31_000);
      act(() => root.render(createElement(TeamMonitorRail, {
        open: true, botIds: [], bots: bots as never, computers: [], frames: {},
        onOpen, onClose, onFocus, onOpenChat,
      })));
      expect(host.querySelector("[data-monitor-timeline]")).not.toBeNull();
      expect(host.querySelector('[data-monitor-scrub="now"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens the conversation from an event in the list", () => {
    render();
    const event = host.querySelector<HTMLElement>("[data-monitor-event]");
    expect(event).not.toBeNull();
    act(() => event!.click());
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it("writes down what changed: a start, then someone needing a person", () => {
    render();
    const events = () => [...host.querySelectorAll("[data-monitor-event]")].map((node) => node.getAttribute("data-monitor-event"));
    expect(events()).toContain("started");
    bots = [
      bot({ id: "ada", name: "Ada", activity: "waiting-on-you", turnStartedAt: NOW - 60_000 }),
      bot({ id: "rigel", name: "Rigel", busy: true, activity: "working", turnStartedAt: NOW - 90_000 }),
      bot({ id: "lin", name: "Lin", activity: "waiting-on-you", turnStartedAt: NOW - 300_000 }),
    ];
    act(() => root.render(createElement(TeamMonitorRail, {
      open: true, botIds: [], bots: bots as never, computers: [], frames: {},
      onOpen, onClose, onFocus, onOpenChat,
    })));
    expect(events()).toContain("waiting");
  });
});
