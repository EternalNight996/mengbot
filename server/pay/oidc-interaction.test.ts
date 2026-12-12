import { describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleOidcInteraction } from "./oidc.ts";

type Recorded = { status: number; headers: Record<string, string>; body: string };

function fakeResponse(): { res: ServerResponse; recorded: Recorded } {
  const recorded: Recorded = { status: 0, headers: {}, body: "" };
  const res = {
    headersSent: false,
    writeHead(status: number, headers: Record<string, string>) {
      recorded.status = status;
      recorded.headers = headers;
      this.headersSent = true;
      return this;
    },
    end(body?: string) {
      recorded.body = String(body ?? "");
      return this;
    },
  };
  return { res: res as unknown as ServerResponse, recorded };
}

function fakeRequest(url: string, method = "GET"): IncomingMessage {
  return { url, method, headers: {} } as unknown as IncomingMessage;
}

const loginOnly = {
  async interactionDetails() {
    return { prompt: { name: "login" }, params: {}, session: undefined };
  },
  async interactionFinished() {},
};

describe("the OIDC interaction page", () => {
  it("sends a visitor with no session to /account instead of showing a second login form", async () => {
    const { res, recorded } = fakeResponse();
    await handleOidcInteraction(loginOnly as never, fakeRequest("/interaction/abc123"), res, {} as never, () => true);
    expect(recorded.status).toBe(302);
    expect(recorded.headers.location).toBe("/account?next=" + encodeURIComponent("/interaction/abc123"));
    expect(recorded.body).toBe("");
  });

  it("keeps the interaction query string on the way to /account", async () => {
    const { res, recorded } = fakeResponse();
    await handleOidcInteraction(loginOnly as never, fakeRequest("/interaction/abc123?client_id=desktop&scope=openid"), res, {} as never, () => true);
    expect(recorded.status).toBe(302);
    expect(recorded.headers.location).toBe("/account?next=" + encodeURIComponent("/interaction/abc123?client_id=desktop&scope=openid"));
  });

  it("finishes the prompt when the shared Cloud session already knows who is here", async () => {
    const { res, recorded } = fakeResponse();
    let finished = 0;
    const provider = {
      async interactionDetails() {
        return { prompt: { name: "login" }, params: {}, session: undefined };
      },
      async interactionFinished() {
        finished += 1;
      },
    };
    await handleOidcInteraction(provider as never, fakeRequest("/interaction/abc123"), res, {} as never, () => true, async () => ({ id: "usr_1" }));
    expect(finished).toBe(1);
    expect(recorded.status).toBe(0);
  });
});
