// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotEditorStore, initialState, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { LiveRoleDialog } from "./LiveRoleDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const claude = {
  instanceId: "claude",
  driverKind: "claudeAgent",
  displayName: "Claude",
  snapshot: { state: "available" },
  models: {
    default: "sonnet-internal-4-5",
    options: [
      { id: "sonnet-internal-4-5", label: "Sonnet 4.5" },
      { id: "opus-internal-7", label: "Opus 4.1", vendor: "Anthropic" },
    ],
  },
} as InstanceInfo;

const bot = (modelSelection: Bot["modelSelection"]): Bot => ({
  id: "atlas", threadId: "t", name: "Atlas", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection,
});
const SEED_ACTIVE = {
  track: "seeduplex",
  providerName: "MengBot 聚合 · Seeduplex",
  model: "doubao-seed-duplex-1.2.6.1",
  voices: [] as Array<{ id: string; label: string }>,
} as const;
const baseLive = { configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5 } as const;

let host: HTMLDivElement;
let root: Root;

const mount = async (candidate: Bot, instances: InstanceInfo[], live: unknown = { ...baseLive, activeVoice: { ...SEED_ACTIVE, voices: [] } }) => {
  const value = {
    state: { ...initialState, bots: [candidate], instances, config: { live } as AppState["config"] },
    dispatch: vi.fn(),
    flushBotPatches: async () => null,
    refreshInstances: async () => {},
    refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(LiveRoleDialog, { botId: candidate.id, onClose: vi.fn() }) }));
  });
  return document.querySelector<HTMLElement>("[data-call-role-dialog]")!;
};
const modelPill = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>("[data-call-role-model]");

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("LiveRoleDialog's header voice model pill", () => {
  it("shows the real active voice model from the service, never the bot's chat model", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "opus-internal-7" }), [claude]);
    const pill = modelPill(dialog);
    expect(pill).not.toBeNull();
    expect(pill!.textContent).toBe("Voice model · doubao-seed-duplex-1.2.6.1");
    expect(pill!.textContent).not.toContain("Opus");
    expect(pill!.textContent).not.toContain("opus-internal-7");
    expect(pill!.getAttribute("title")).toBe("MengBot 聚合 · Seeduplex · doubao-seed-duplex-1.2.6.1");
    expect(pill!.getAttribute("aria-label")).toBe("MengBot 聚合 · Seeduplex · doubao-seed-duplex-1.2.6.1");
    // Even with a rich chat model selection installed, the pill ignores it.
    expect(dialog.textContent).not.toContain("Current model");
    expect(dialog.textContent).not.toContain("Sonnet 4.5");

    const header = dialog.querySelector<HTMLElement>('[role="dialog"] > header')!;
    expect(header.className).toContain("flex-wrap");
    const close = header.querySelector<HTMLButtonElement>("[data-call-role-close]")!;
    const order = [...header.querySelectorAll("[data-call-role-model], [data-call-role-close]")]
      .map((element) => (element.hasAttribute("data-call-role-model") ? "model" : "close"));
    expect(order).toEqual(["model", "close"]);
    expect(pill!.parentElement).toBe(close.parentElement);
    // A long model name can wrap inside the pill; the close button never shrinks.
    expect(pill!.className).toContain("max-w-full");
    expect(pill!.className).toContain("break-words");
    expect(close.className).toContain("shrink-0");
  });

  it("follows the active line: on a MOSS call it names the MOSS realtime model", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "" }), [claude], {
      ...baseLive, activeVoice: { track: "moss", providerName: "MengBot 聚合实时语音", model: "moss-vl-realtime-1.0", voices: [] },
    } as never);
    expect(modelPill(dialog)?.textContent).toBe("Voice model · moss-vl-realtime-1.0");
    expect(modelPill(dialog)?.getAttribute("title")).toBe("MengBot 聚合实时语音 · moss-vl-realtime-1.0");
  });

  it("falls back to the saved effective liveModel when the service has no active voice descriptor yet", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "opus-internal-7" }), [claude], {
      ...baseLive, liveModel: "doubao-seed-duplex-1.2.6.1",
    } as never);
    expect(modelPill(dialog)?.textContent).toBe("Voice model · doubao-seed-duplex-1.2.6.1");
  });

  it("shows no empty pill when there is no voice model information at all, while the settings still render", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "opus-internal-7" }), [claude], {
      ...baseLive, provider: "openai",
    } as never);
    expect(modelPill(dialog)).toBeNull();
    expect(dialog.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("Call settings");
    expect(dialog.querySelector("h2")?.textContent).toBe("Call settings");
    expect(dialog.querySelector('[data-call-role-tab="basic"]')).not.toBeNull();
    expect(dialog.querySelector("[data-live-sound-card]")).not.toBeNull();
    expect(dialog.querySelector("[data-call-role-close]")).not.toBeNull();
    expect(dialog.querySelector("[data-call-role-save]")).not.toBeNull();
  });
});