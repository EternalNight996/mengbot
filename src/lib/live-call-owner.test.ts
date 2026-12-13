import { describe, expect, it } from "vitest";

import { mengbotLiveModel, mengbotLiveTransportOpen } from "./live-call-owner";

const aggregate = { provider: "mengbot" as const, liveModel: "hy-realtime-2.0" };

describe("who answers a Live call", () => {
  it("keeps this build's own word: the aggregate relay is not open yet", () => {
    // server/live/live-domestic.ts refuses a session on this provider while shared/live-providers.ts
    // marks it unavailable, so no MengBot model may be named here. When the relay is confirmed this
    // expectation flips and the call prompt starts naming the model — check that card then.
    expect(mengbotLiveTransportOpen(), "the MengBot realtime relay's availability changed").toBe(false);
    expect(mengbotLiveModel({ takeover: true, live: aggregate })).toBeNull();
  });

  it("names the resolved model once the transport is open and the gateway owns the call", () => {
    expect(mengbotLiveModel({ takeover: true, live: aggregate, transportOpen: true })).toBe("hy-realtime-2.0");
  });

  it("falls back to the assigned aggregate model when the settings name none", () => {
    expect(mengbotLiveModel({
      takeover: true, live: { provider: "mengbot", liveModel: "  " }, assignedCall: "mb:mengbot-realtime", transportOpen: true,
    })).toBe("mengbot-realtime");
    expect(mengbotLiveModel({ takeover: true, live: { provider: "mengbot" }, transportOpen: true })).toBeNull();
  });

  it("says nothing when takeover is off or the call really runs on the person's own provider", () => {
    expect(mengbotLiveModel({ takeover: false, live: aggregate, transportOpen: true })).toBeNull();
    expect(mengbotLiveModel({
      takeover: true,
      live: { provider: "openai", liveModel: "gpt-live-1" },
      assignedCall: "mb:hy-realtime-2.0",
      transportOpen: true,
    })).toBeNull();
  });
});
