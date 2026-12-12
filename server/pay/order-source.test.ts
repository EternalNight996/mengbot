import { describe, expect, it } from "vitest";

import { declaredSource, noteWithSource, orderSourceToken, sourceChannel, sourceMatches } from "./order-source.ts";

describe("order source attribution", () => {
  it("records the channel a purchase came from", () => {
    expect(orderSourceToken("client", "subscription")).toBe("client.subscribe");
    expect(orderSourceToken("client.app_card", "subscription")).toBe("client.app_card");
    expect(orderSourceToken("mall", "unlock")).toBe("mall.unlock");
    expect(orderSourceToken("market", "subscription")).toBe("market.subscribe");
    expect(orderSourceToken("web", "unlock")).toBe("web.unlock");
    expect(orderSourceToken("api", "subscription")).toBe("api.subscribe");
  });

  it("keeps registered partners and merchant orders", () => {
    expect(orderSourceToken("memory-eternal", "subscription")).toBe("memory-eternal");
    expect(orderSourceToken("", "subscription", "acme")).toBe("merchant-acme");
  });

  it("reads the older page tokens as web entries, so old orders keep one meaning", () => {
    expect(orderSourceToken("unlock", "unlock")).toBe("web.unlock");
    expect(orderSourceToken("subscribe", "subscription")).toBe("web.subscribe");
  });

  it("never leaves an order without a source, and marks what it cannot vouch for", () => {
    expect(orderSourceToken("", "subscription")).toBe("web.subscribe");
    expect(orderSourceToken("", "unlock")).toBe("web.unlock");
    expect(orderSourceToken("random-channel", "unlock")).toBe("unverified");
    expect(orderSourceToken("<script>", "unlock")).toBe("unverified");
  });

  it("writes one source into the note and keeps the buyer's remark", () => {
    expect(noteWithSource("请发到 a@b.c", "client.app_card")).toBe("source:client.app_card 请发到 a@b.c");
    expect(noteWithSource("source:memory-eternal 旧备注", "web.subscribe")).toBe("source:web.subscribe 旧备注");
    expect(declaredSource("source:memory-eternal 旧备注")).toBe("memory-eternal");
    expect(declaredSource("没有来源")).toBe("");
  });

  it("filters by channel, not just by the exact token", () => {
    expect(sourceMatches("client.app_card", "client")).toBe(true);
    expect(sourceMatches("client", "client")).toBe(true);
    expect(sourceMatches("mall.unlock", "client")).toBe(false);
    expect(sourceChannel("client.app_card")).toBe("client");
  });
});
