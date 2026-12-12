import { afterEach, describe, expect, it, vi } from "vitest";

import {
  APP_CONTACT_EMAIL,
  FEEDBACK_SUBJECT,
  FEEDBACK_URL,
  WEBMAIL_URL,
  feedbackBody,
  feedbackDraft,
  feedbackDraftText,
  openEmailDraft,
  openExternalLink,
} from "./app-links";

afterEach(() => vi.unstubAllGlobals());

describe("the feedback draft", () => {
  it("is a mailto: draft to the company mailbox with the subject and the build body", () => {
    expect(FEEDBACK_URL.startsWith("mailto:" + APP_CONTACT_EMAIL + "?subject=")).toBe(true);
    expect(FEEDBACK_URL).toContain(encodeURIComponent(FEEDBACK_SUBJECT));
    expect(FEEDBACK_URL).toContain(encodeURIComponent("版本："));
  });

  it("builds the same draft from an explicit subject and body", () => {
    const draft = feedbackDraft("Hi", "Body line");
    expect(draft).toBe("mailto:" + APP_CONTACT_EMAIL + "?subject=Hi&body=Body%20line");
  });

  it("gives the whole draft as text, so it can be pasted into any mailbox", () => {
    const text = feedbackDraftText("Hi", "Body line");
    expect(text).toBe("收件人：" + APP_CONTACT_EMAIL + "\n主题：Hi\n\nBody line");
    expect(feedbackDraftText()).toContain("版本：");
  });

  it("names the mailbox's web page", () => {
    expect(WEBMAIL_URL).toBe("https://mail.163.com");
  });

  it("leaves the version and platform lines for a window that can say", () => {
    vi.stubGlobal("window", { ogb: { platform: "win32" } });
    expect(feedbackBody()).toContain("平台：Windows");
  });
});

describe("openEmailDraft", () => {
  it("asks the desktop app to open it, and passes a refusal on", async () => {
    const openExternal = vi.fn(async () => true);
    vi.stubGlobal("window", { ogb: { openExternal } });
    await openEmailDraft(FEEDBACK_URL);
    expect(openExternal).toHaveBeenCalledWith(FEEDBACK_URL);

    openExternal.mockRejectedValueOnce(new Error("This computer has no mail app that can write the draft"));
    await expect(openEmailDraft(FEEDBACK_URL)).rejects.toThrow(/no mail app/);
  });

  it("navigates to the draft in a browser, where no bridge exists", async () => {
    const location = { href: "" };
    vi.stubGlobal("window", { location });
    await openEmailDraft(FEEDBACK_URL);
    expect(location.href).toBe(FEEDBACK_URL);
  });

  it("still opens web links through the bridge, or a new tab in a browser", async () => {
    const openExternal = vi.fn(async () => true);
    vi.stubGlobal("window", { ogb: { openExternal } });
    await openExternalLink("https://example.com/help");
    expect(openExternal).toHaveBeenCalledWith("https://example.com/help");

    const open = vi.fn();
    vi.stubGlobal("window", { open });
    await openExternalLink("https://example.com/help");
    expect(open).toHaveBeenCalledWith("https://example.com/help", "_blank", "noopener,noreferrer");
  });
});
