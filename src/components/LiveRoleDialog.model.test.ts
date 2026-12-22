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
const live = { configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5 };

let host: HTMLDivElement;
let root: Root;

const mount = async (candidate: Bot, instances: InstanceInfo[]) => {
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

describe("LiveRoleDialog's current model pill", () => {
  it("shows the bot's actual model by its readable picker name in the header, left of the close button", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "opus-internal-7" }), [claude]);
    const pill = modelPill(dialog);
    expect(pill).not.toBeNull();
    expect(pill!.textContent).toBe("Current model · Opus 4.1");
    expect(pill!.textContent).not.toContain("opus-internal-7");
    expect(pill!.getAttribute("title")).toBe("Model: Opus 4.1 (Anthropic)");
    expect(pill!.getAttribute("aria-label")).toBe("Model: Opus 4.1 (Anthropic)");

    const header = dialog.querySelector<HTMLElement>('[role="dialog"] > div')!;
    expect(header.className).toContain("flex-wrap");
    const close = header.querySelector<HTMLButtonElement>("[data-call-role-close]")!;
    const order = [...header.querySelectorAll("[data-call-role-model], [data-call-role-close]")]
      .map((element) => (element.hasAttribute("data-call-role-model") ? "model" : "close"));
    expect(order).toEqual(["model", "close"]);
    expect(pill!.parentElement).toBe(close.parentElement);
    // A long name can wrap inside the pill; the title block can wrap below it and the close button never shrinks.
    expect(pill!.className).toContain("max-w-full");
    expect(pill!.className).toContain("break-words");
    expect(close.className).toContain("shrink-0");
  });

  it("names the engine's default model when the bot has not chosen one", async () => {
    const dialog = await mount(bot({ instanceId: "claude", model: "" }), [claude]);
    expect(modelPill(dialog)?.textContent).toBe("Current model · Sonnet 4.5");
    expect(modelPill(dialog)?.getAttribute("title")).toBe("Model: Sonnet 4.5 (Claude)");
  });

  it("falls back to the saved raw model id when the engine is not installed", async () => {
    const dialog = await mount(bot({ instanceId: "uninstalled-engine", model: "private-preview-77b" }), [claude]);
    expect(modelPill(dialog)?.textContent).toBe("Current model · private-preview-77b");
    expect(modelPill(dialog)?.getAttribute("title")).toBe("private-preview-77b");
    expect(modelPill(dialog)?.getAttribute("aria-label")).toBe("private-preview-77b");
  });

  it("shows no empty pill when there is no model information at all, while the role form still renders", async () => {
    const dialog = await mount(bot({ instanceId: "uninstalled-engine", model: "" }), []);
    expect(modelPill(dialog)).toBeNull();
    expect(dialog.querySelector("h2")?.textContent).toBe("Call character");
    expect(dialog.querySelector("[data-call-role-name]")).not.toBeNull();
    expect(dialog.querySelector("[data-call-role-close]")).not.toBeNull();
  });
});
