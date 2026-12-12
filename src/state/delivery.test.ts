import { afterEach, describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../../shared/runtime-events";
import { dismissDelivery, noteDeliveryEvent, threadDelivery } from "./delivery";

const report = (over: Partial<{ left: string[] }> = {}) => ({
  done: ["settings row added in src/components/SettingsModal.tsx"],
  left: over.left ?? ["no test yet"],
  verify: ["pnpm typecheck"],
  next: ["add the test"],
});

const delivery = (threadId = "t1", turnId = "turn-1"): RuntimeEvent => ({
  eventId: "e1", provider: "fake", threadId, createdAt: "", turnId, type: "turn.delivery", report: report(),
}) as RuntimeEvent;

const started = (threadId = "t1", turnId = "turn-2"): RuntimeEvent => ({
  eventId: "e2", provider: "fake", threadId, createdAt: "", turnId, type: "turn.started",
}) as RuntimeEvent;

afterEach(() => { dismissDelivery("t1"); dismissDelivery("t2"); });

describe("thread delivery", () => {
  it("keeps the report a turn delivered", () => {
    noteDeliveryEvent(delivery());
    expect(threadDelivery("t1")?.report).toMatchObject({ verify: ["pnpm typecheck"], next: ["add the test"] });
    expect(threadDelivery("t1")?.turnId).toBe("turn-1");
    expect(threadDelivery("t2")).toBeUndefined();
  });

  it("clears the card when the next turn starts, because it no longer describes the thread", () => {
    noteDeliveryEvent(delivery());
    noteDeliveryEvent(started());
    expect(threadDelivery("t1")).toBeUndefined();
  });

  it("can be dismissed like any other card", () => {
    noteDeliveryEvent(delivery());
    dismissDelivery("t1");
    expect(threadDelivery("t1")).toBeUndefined();
  });

  it("ignores every other runtime event", () => {
    noteDeliveryEvent({ eventId: "e3", provider: "fake", threadId: "t1", createdAt: "", type: "turn.completed", ok: true } as RuntimeEvent);
    expect(threadDelivery("t1")).toBeUndefined();
  });
});
