import { describe, expect, it } from "vitest";

import { currentApprovalJump, requestApprovalJump, resetApprovalJumpForTests } from "./approval-jump";

describe("asking a conversation to show its pending approval", () => {
  it("counts each request for the same thread", () => {
    resetApprovalJumpForTests();
    expect(currentApprovalJump()).toBeNull();
    requestApprovalJump("thread-1");
    expect(currentApprovalJump()).toEqual({ threadId: "thread-1", nonce: 1 });
    requestApprovalJump("thread-1");
    expect(currentApprovalJump()).toEqual({ threadId: "thread-1", nonce: 2 });
  });

  it("moves to the thread that asked", () => {
    resetApprovalJumpForTests();
    requestApprovalJump("thread-1");
    requestApprovalJump("thread-2");
    expect(currentApprovalJump()).toEqual({ threadId: "thread-2", nonce: 2 });
  });

  it("ignores a request with no thread", () => {
    resetApprovalJumpForTests();
    requestApprovalJump("");
    expect(currentApprovalJump()).toBeNull();
  });
});
