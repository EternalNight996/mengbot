import { describe, expect, it } from "vitest";

import { mengbotLiveModel, mengbotLiveTransportOpen } from "./live-call-owner";

const aggregate = { provider: "mengbot" as const, liveModel: "hy-realtime-2.0" };

describe("who answers a Live call", () => {
  it("names the aggregate model now that the gateway catalogue publishes the openai-ws relay", () => {
    // GET /v1/catalog carries realtime with protocol openai-ws (moss-vl-realtime-1.0), so shared/live-providers.ts
    // no longer marks the MengBot relay unavailable and the call prompt names the resolved model.
    expect(mengbotLiveTransportOpen()).toBe(true);
    expect(mengbotLiveModel({ takeover: true, live: aggregate })).toBe("hy-realtime-2.0");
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

  it("names the aggregate call model even when chat takeover is off, but says nothing for the person's own provider", () => {
    // Realtime is its own capability: a person who connected MengBot for calls sees the model without chat takeover.
    expect(mengbotLiveModel({ takeover: false, live: aggregate, transportOpen: true })).toBe("hy-realtime-2.0");
    expect(mengbotLiveModel({
      takeover: true,
      live: { provider: "openai", liveModel: "gpt-live-1" },
      assignedCall: "mb:hy-realtime-2.0",
      transportOpen: true,
    })).toBeNull();
  });
});
