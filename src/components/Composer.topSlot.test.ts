// @vitest-environment happy-dom
// The live-call header rides inside the composer's own stack: draft attachments, the header, then the input shell.
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { endCall } from "@/lib/call";
import { restoreComposerDraft } from "@/lib/drafts";
import { configureLiveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";

const fixture = vi.hoisted(() => ({ advanced: false, dispatch: vi.fn() }));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [bot], liveCall: null, instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: false },
      models: { default: "opus-internal-7", options: [{ id: "opus-internal-7", label: "Opus 4.1" }] },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/cloud-guest", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/cloud-guest")>(), useReactor: () => "user" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: vi.fn() }));
vi.mock("./CallView", () => ({ CallButton: () => null }));
vi.mock("./GroupCallView", () => ({ GroupCallButton: () => null }));

import { Composer } from "./Composer";
import { LiveCallBar } from "./LiveCallBar";

const bot: Bot = {
  id: "atlas", threadId: "atlas-thread", name: "Atlas", title: "", description: "",
  color: "purple", notifications: false, unread: false, busy: false, messages: [], approvalMode: "ask",
  modelSelection: { instanceId: ENGINE, model: "opus-internal-7" },
};
const draftId = `bot:${bot.id}:${bot.threadId}`;
const noCall = () => resetLiveMedia();
const startConnecting = () => {
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
  void startLiveCall({ botId: bot.id, threadId: bot.threadId });
};

let root: Root;
let container: HTMLDivElement;
const render = (props: Parameters<typeof Composer>[0]) => flushSync(() => root.render(createElement(Composer, props)));
const shell = () => container.querySelector<HTMLElement>('[data-tour="composer"]')!;

beforeEach(() => {
  fixture.advanced = false;
  noCall();
  endCall();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  restoreComposerDraft(draftId, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  resetLiveMedia();
  endCall();
  restoreComposerDraft(draftId, { text: "", attachments: [] });
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Composer's topSlot", () => {
  it("renders the slot below the draft attachments and immediately before the input shell", () => {
    restoreComposerDraft(draftId, {
      text: "look at this",
      attachments: [{ kind: "file", id: "f1", path: "C:\\docs\\spec.pdf", name: "spec.pdf", size: 2048 }],
    });
    const marker: ReactNode = createElement("div", { "data-test-top-slot": "" }, "slot");
    render({ bot, topSlot: marker });

    const chip = container.querySelector<HTMLElement>('button[aria-label^="Remove "]')!.parentElement!;
    const slot = container.querySelector<HTMLElement>("[data-test-top-slot]")!;
    const input = shell();
    // DOM order: attachment preview → topSlot → composer shell, with the slot in the shell's own relative stack.
    expect(chip.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(slot.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(slot.parentElement).toBe(input.parentElement);
    expect(slot.nextElementSibling).toBe(input);
    expect(slot.previousElementSibling?.hasAttribute("data-composer-backdrop")).toBe(true);
    expect(container.querySelector("textarea")).not.toBeNull();
  });

  it("leaves the composer markup exactly as it was when the live call slot renders nothing", () => {
    render({ bot, topSlot: createElement(LiveCallBar, { bot, attached: true }) });
    const withIdleSlot = container.innerHTML;
    expect(container.querySelector('[role="region"]')).toBeNull();
    render({ bot });
    expect(container.innerHTML).toBe(withIdleSlot);
  });

  it("attaches the running call as a compact header on the shell's top edge with its controls intact", () => {
    startConnecting();
    render({ bot, topSlot: createElement(LiveCallBar, { bot, attached: true }) });
    const bar = container.querySelector<HTMLElement>('[role="region"]')!;
    const input = shell();
    expect(bar).not.toBeNull();
    expect(bar.parentElement).toBe(input.parentElement);
    expect(bar.nextElementSibling).toBe(input);
    expect(bar.className.split(" ")).toEqual(expect.arrayContaining([
      "relative", "z-20", "-mb-1.5", "w-full", "rounded-2xl", "bg-panel", "border-success/40", "pointer-events-auto",
    ]));
    expect(bar.className.split(" ")).not.toContain("mx-5");
    expect(bar.textContent).toContain("Live with Atlas · Connecting…");
    expect(bar.querySelector('[role="region"] [data-call-role-gear]')).not.toBeNull();
    expect(bar.querySelector('button[aria-label="Mute"]')).not.toBeNull();
    expect(bar.querySelector('button[aria-label="Hang up"]')).not.toBeNull();
    // The input row and its actions still live in the shell, untouched by the header.
    expect(input.querySelector("textarea")).not.toBeNull();
    expect(input.querySelector('[data-composer-actions]')).not.toBeNull();
  });

  it("renders referenceChips inside the input row before the textarea, and leaves the markup untouched without them", () => {
    render({ bot });
    const plain = container.innerHTML;
    render({ bot, referenceChips: createElement("span", { "data-test-reference": "" }, "剪映") });
    const reference = container.querySelector<HTMLElement>("[data-test-reference]")!;
    const tray = reference.closest<HTMLElement>("[data-composer-references]")!;
    expect(tray).not.toBeNull();
    expect(tray.closest("[data-tour=\"composer\"]")).toBe(shell());
    expect(tray.compareDocumentPosition(container.querySelector("textarea")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    render({ bot });
    expect(container.querySelector("[data-composer-references]")).toBeNull();
    expect(container.innerHTML).toBe(plain);
  });
});
