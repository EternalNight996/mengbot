import { afterEach, describe, expect, it } from "vitest";

import { buildNotification } from "./notify.ts";
import "./server-line-packs.ts";

const bot = { id: "bot-1", name: "Scout", threadId: "thread-1" };
const saved = process.env.MENGBOT_NOTIFY_LANG;
afterEach(() => {
  if (saved === undefined) delete process.env.MENGBOT_NOTIFY_LANG;
});

describe("a notification about work a desktop app ran", () => {
  it("carries one more line, in the same words the chat and the thread row use", () => {
    const plain = buildNotification("done", bot, "thread-1", "pushed the branch");
    expect(plain?.body).toBe("pushed the branch");
    const told = buildNotification("done", bot, "thread-1", "pushed the branch", { client: "DeepSeek Harness Desktop" });
    expect(told?.title).toBe(plain?.title);
    expect(told?.body.split("\n")).toEqual(["pushed the branch", "Executed by DeepSeek Harness Desktop"]);
  });

  it("keeps the line when the app said nothing at all", () => {
    expect(buildNotification("done", bot, "thread-1", "all done", { client: "DeepSeek Harness Desktop" })?.body)
      .toBe("all done\nExecuted by DeepSeek Harness Desktop");
    // A done notification still needs a body: an empty app report is no notification, the sentence alone is not one.
    expect(buildNotification("done", bot, "thread-1", "", { client: "DeepSeek Harness Desktop" })).toBeNull();
  });

  it("says nothing extra for an engine MengBot runs itself", () => {
    expect(buildNotification("done", bot, "thread-1", "all done")?.body).toBe("all done");
  });
});
