// @vitest-environment happy-dom
// Chat selectors after a self-configured model is typed for realtime calls: only chat rows are offered,
// while an already-saved bot selection stays named and visibly marked unavailable.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  advanced: false,
  instances: [] as InstanceInfo[],
  bots: [] as Bot[],
  dispatch: vi.fn(),
  refreshModels: vi.fn(() => Promise.resolve()),
  refreshInstances: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/store")>()),
  useStore: () => ({
    state: { instances: fixture.instances, bots: fixture.bots, modelVariantSessions: {}, config: {} },
    dispatch: fixture.dispatch,
    refreshInstances: fixture.refreshInstances,
    refreshModels: fixture.refreshModels,
  }),
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: () => {} }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));

const { ModelPicker } = await import("./ModelPicker");

type Option = InstanceInfo["models"]["options"][number];
const BOTH = ["chat", "realtime"] as ("chat" | "realtime")[];
const typed = (id: string, label: string, type: "chat" | "realtime", patch: Partial<Option> = {}): Option => ({
  id, label, custom: true, modelType: type, typeSource: type === "chat" ? "adapter" : "declared",
  ...(type === "realtime" ? { declaredType: "realtime" as const } : {}), availableTypes: [...BOTH], routable: true, ...patch,
});
const gateway = (): InstanceInfo => ({
  instanceId: "gateway", driverKind: "openai-compat", displayName: "My Gateway", access: "api", enabled: true,
  snapshot: { state: "available", authenticated: true },
  models: { default: "gpt-live", options: [
    typed("gpt-chat", "GPT Chat", "chat"),
    typed("gpt-chat-2", "GPT Chat Two", "chat"),
    typed("gpt-live", "GPT Live", "realtime"),
    typed("gpt-bad", "GPT Bad", "realtime", { availableTypes: ["chat"], routable: false }),
  ] },
});
const botOn = (model: string): Bot => ({
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId: "gateway", model },
});

let host: HTMLDivElement;
let root: Root;
const render = (bot: Bot) => flushSync(() => root.render(createElement(ModelPicker, { bot, threadId: bot.threadId })));
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const chip = () => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!;
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]");
const open = async () => { chip().focus(); flushSync(() => chip().click()); await settle(); };
const candidateTexts = () => [...(menu()?.querySelectorAll<HTMLElement>("[data-model-list] button") ?? [])].map((row) => row.textContent ?? "");

beforeEach(() => {
  fixture.advanced = false;
  fixture.instances = [gateway()];
  fixture.bots = [];
  fixture.dispatch.mockReset();
  document.documentElement.dataset.reducedMotion = "true";
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("a bot whose saved chat model is typed realtime", () => {
  it("keeps the simple menu's current selection named, warns visibly, and never auto-switches the bot", async () => {
    const bot = botOn("gpt-live");
    fixture.bots = [bot];
    render(bot);
    expect(host.querySelector("[data-model-type-warning]")?.textContent).toContain("This model is set to Realtime call");
    await open();
    const current = menu()!.querySelector("[data-current-model]")!;
    expect(current.textContent).toContain("GPT Live");
    expect(current.textContent).toContain("Unavailable · not a chat model");
    const offered = [...menu()!.querySelectorAll<HTMLElement>('[data-simple-provider="gateway"] [data-menu-row]')].map((row) => row.textContent ?? "");
    expect(offered.join(" | ")).toContain("GPT Chat");
    expect(offered.join(" | ")).not.toContain("GPT Live");
    expect(offered.join(" | ")).not.toContain("GPT Bad");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("offers only chat models in the simple menu when the saved selection is valid", async () => {
    const bot = botOn("gpt-chat");
    fixture.bots = [bot];
    render(bot);
    expect(host.querySelector("[data-model-type-warning]")).toBeNull();
    await open();
    const offered = [...menu()!.querySelectorAll<HTMLElement>('[data-simple-provider="gateway"] [data-menu-row]')].map((row) => row.textContent ?? "");
    expect(offered.join(" | ")).toContain("GPT Chat Two");
    expect(offered.join(" | ")).not.toContain("GPT Live");
    expect(offered.join(" | ")).not.toContain("GPT Bad");
    expect(menu()!.textContent).not.toContain("Unavailable · not a chat model");
  });

  it("shows an explicit type mismatch in the advanced picker and leaves the non-chat row out of candidates", async () => {
    fixture.advanced = true;
    const bot = botOn("gpt-live");
    fixture.bots = [bot];
    render(bot);
    expect(host.querySelector("[data-model-type-warning]")?.textContent).toContain("cannot be used for chat");
    await open();
    const warning = menu()!.querySelector("[data-model-type-warning]");
    expect(warning?.textContent).toContain("Realtime call");
    expect(warning?.textContent).toContain("cannot be used for chat");
    const offered = candidateTexts();
    expect(offered.join(" | ")).toContain("GPT Chat");
    expect(offered.join(" | ")).toContain("GPT Chat Two");
    expect(offered.join(" | ")).not.toContain("GPT Live");
    expect(offered.join(" | ")).not.toContain("GPT Bad");
    expect(menu()!.querySelectorAll('[data-model-type-tag="chat"]').length).toBeGreaterThanOrEqual(2);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("labels valid chat rows with their effective type in the advanced picker and shows no warning", async () => {
    fixture.advanced = true;
    const bot = botOn("gpt-chat");
    fixture.bots = [bot];
    render(bot);
    expect(host.querySelector("[data-model-type-warning]")).toBeNull();
    await open();
    expect(menu()!.querySelector("[data-model-type-warning]")).toBeNull();
    const offered = candidateTexts();
    expect(offered.join(" | ")).toContain("GPT Chat Two");
    expect(offered.join(" | ")).not.toContain("GPT Live");
    expect(offered.join(" | ")).not.toContain("GPT Bad");
    expect(menu()!.querySelectorAll('[data-model-type-tag="chat"]').length).toBeGreaterThanOrEqual(2);
  });
});
