// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  draft: vi.fn(async (_url: string) => {}),
  link: vi.fn(async (_url: string) => {}),
  copy: vi.fn(async (_text: string): Promise<"copied" | "failed" | "empty"> => "copied"),
}));

vi.mock("@/lib/app-links", async (original) => ({
  ...(await original<typeof import("@/lib/app-links")>()),
  openEmailDraft: (url: string) => fx.draft(url),
  openExternalLink: (url: string) => fx.link(url),
}));
vi.mock("@/lib/copy-text", () => ({ copyText: (text: string) => fx.copy(text) }));

const { FeedbackDialog, feedbackAttemptNote } = await import("./FeedbackDialog");
const { APP_CONTACT_EMAIL, FEEDBACK_SUBJECT, FEEDBACK_URL, WEBMAIL_URL, feedbackDraftText } = await import("@/lib/app-links");

let host: HTMLDivElement;
let root: Root;

function show(open: boolean, onClose = () => {}) {
  flushSync(() => root.render(createElement(FeedbackDialog, { open, onClose })));
}
const api = (name: string) => host.querySelector<HTMLElement>(`[data-feedback-${name}]`);

beforeEach(() => {
  setLocale("en");
  fx.draft.mockReset().mockResolvedValue(undefined);
  fx.link.mockReset().mockResolvedValue(undefined);
  fx.copy.mockReset().mockResolvedValue("copied");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("the feedback dialog", () => {
  it("asks the mail app for the draft as soon as it opens, with the subject and body in front of the person", async () => {
    show(true);
    expect(api("to")!.textContent).toBe(APP_CONTACT_EMAIL);
    expect(api("subject")!.textContent).toBe(FEEDBACK_SUBJECT);
    expect(api("body")!.textContent).toContain("版本：");
    expect(fx.draft).toHaveBeenCalledWith(FEEDBACK_URL);
    await vi.waitFor(() => expect(api("status")!.dataset.feedbackStatus).toBe("opened"));
  });

  it("says the computer has no mail app when the system refuses, and keeps the other ways to send on screen", async () => {
    fx.draft.mockRejectedValue(new Error("This computer has no mail app that can write the draft"));
    show(true);
    await vi.waitFor(() => expect(api("status")!.dataset.feedbackStatus).toBe("failed"));
    expect(api("status")!.textContent).toContain("no mail app");
    expect(api("copy")).not.toBeNull();
    expect(api("webmail")).not.toBeNull();
    expect(api("retry")).not.toBeNull();
  });

  it("tries the mail app again when the person asks", async () => {
    fx.draft.mockRejectedValueOnce(new Error("refused"));
    show(true);
    await vi.waitFor(() => expect(fx.draft).toHaveBeenCalledTimes(1));
    flushSync(() => api("retry")!.click());
    await vi.waitFor(() => expect(fx.draft).toHaveBeenCalledTimes(2));
  });

  it("copies the whole draft, and says when the copy failed", async () => {
    show(true);
    flushSync(() => api("copy")!.click());
    await vi.waitFor(() => expect(api("copied")!.dataset.feedbackCopied).toBe("copied"));
    expect(fx.copy).toHaveBeenCalledWith(feedbackDraftText());

    fx.copy.mockResolvedValueOnce("failed");
    flushSync(() => api("copy")!.click());
    await vi.waitFor(() => expect(api("copied")!.dataset.feedbackCopied).toBe("failed"));
  });

  it("opens the mailbox's web page as the last way to send", async () => {
    show(true);
    flushSync(() => api("webmail")!.click());
    expect(fx.link).toHaveBeenCalledWith(WEBMAIL_URL);
  });

  it("closes on its button and on Escape", () => {
    const onClose = vi.fn();
    show(true, onClose);
    flushSync(() => api("close")!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(2);
    show(false);
    expect(host.querySelector("[data-feedback-dialog]")).toBeNull();
  });
});

describe("feedbackAttemptNote", () => {
  it("tells the person what to do when nothing opened", () => {
    expect(feedbackAttemptNote("trying")).toContain("Opening");
    expect(feedbackAttemptNote("opened")).toContain("If no mail window appeared");
    expect(feedbackAttemptNote("failed")).toContain(APP_CONTACT_EMAIL);
  });
});
