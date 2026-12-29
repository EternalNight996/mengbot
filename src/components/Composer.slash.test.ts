// @vitest-environment happy-dom
// The / menu in the real composer: skills can be picked anywhere in a message, built-in commands only at its start.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";

const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [bot], instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: true },
    }] },
    dispatch: vi.fn(),
  }) };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/lib/use-slash-skills", () => ({
  useSlashSkills: (_botId: string | undefined, _threadId: string, active: boolean) =>
    active ? [{ name: "standup", description: "Writes the weekly standup note." }] : [],
}));
vi.mock("@/lib/mcp-servers", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/mcp-servers")>();
  return {
    ...original,
    useMcpServers: () => ({
      servers: [
        { name: "jianying", enabled: true },
        { name: "automata-playwright", enabled: true },
        { name: "hidden-plugin", enabled: true, offFor: ["slash-bot"] },
        { name: "disabled-plugin", enabled: false },
      ],
      error: false,
      refresh: async () => [],
    }),
  };
});
vi.mock("./CallView", () => ({ CallButton: () => null }));

import { Composer } from "./Composer";

const bot: Bot = {
  id: "slash-bot", threadId: "slash-thread", name: "Atlas", title: "", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: ENGINE, model: "fake" },
};
const draftId = `bot:${bot.id}:${bot.threadId}`;

describe("the / menu in the composer", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    restoreComposerDraft(draftId, { text: "", attachments: [] });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    flushSync(() => root.render(createElement(Composer, { bot })));
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    restoreComposerDraft(draftId, { text: "", attachments: [] });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function fill(text: string, caret = text.length) {
    flushSync(() => restoreComposerDraft(draftId, { text, attachments: [] }));
    const input = container.querySelector("textarea")!;
    input.setSelectionRange(caret, caret);
    flushSync(() => input.dispatchEvent(new KeyboardEvent("keyup", { key: "/", bubbles: true })));
    return input;
  }
  const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
  const labels = () => options().map((option) => option.querySelector(".truncate")?.textContent);

  it("offers built-in commands, skills and plugins at the start of a message, with typed colours", () => {
    fill("/");
    expect(labels()).toEqual(["/goal", "/learn", "/setup", "/standup", "#automata-playwright", t("videoAssembly.app.jianying.name")]);
    expect(options().map((option) => option.getAttribute("data-command-kind"))).toEqual(["command", "command", "command", "skill", "plugin", "plugin"]);
    expect([...container.querySelectorAll("[data-command-group]")].map((group) => group.getAttribute("data-command-group"))).toEqual(["command", "skill", "plugin"]);
    expect(container.querySelector("[data-command-trigger]")?.getAttribute("data-command-trigger")).toBe("/");
    // Amber = plugin, violet = skill; built-ins stay on the theme accent.
    expect(options()[4]!.querySelector(".truncate")?.className).toContain("text-[#fbbf24]");
    expect(options()[3]!.querySelector(".truncate")?.className).toContain("text-[#c4b5fd]");
    expect(options()[3]!.textContent).toContain("skill");
    expect(options()[4]!.textContent).toContain("plugin");
    // Disabled and off-for-this-bot plugins never appear.
    expect(labels()).not.toContain("#hidden-plugin");
    expect(labels()).not.toContain("#disabled-plugin");
  });

  it("offers only skills after a space later in the message, and puts the pick in place", () => {
    const input = fill("write it up with /");
    expect(labels()).toEqual(["/standup", "#automata-playwright", t("videoAssembly.app.jianying.name")]);
    flushSync(() => options()[0]!.click());
    expect(input.value).toBe("write it up with /standup ");
    const token = container.querySelector('[data-composer-token="skill"]');
    expect(token?.textContent).toBe("/standup");
    expect(token?.className).toContain("composer-token-skill");
  });

  it("adds no second space when text already follows the pick", () => {
    const input = fill("use /st later", "use /st".length);
    flushSync(() => options()[0]!.click());
    expect(input.value).toBe("use /standup later");
  });

  it("opens nothing inside a path or link", () => {
    fill("open notes/st");
    expect(options()).toEqual([]);
    fill("see https://x.test/");
    expect(options()).toEqual([]);
  });

  it("opens a plugin-only # menu, inserts #plugin in amber and keeps plugins out of the skill slots", () => {
    const input = fill("#");
    expect(labels()).toEqual(["#automata-playwright", t("videoAssembly.app.jianying.name")]);
    expect(options().every((option) => option.getAttribute("data-command-kind") === "plugin")).toBe(true);
    expect(container.querySelector("[data-command-trigger]")?.getAttribute("data-command-trigger")).toBe("#");
    expect(container.querySelector("[data-command-group]")).toBeNull();
    flushSync(() => options()[1]!.click());
    expect(input.value).toBe("#jianying ");
    expect(options()).toEqual([]);
    const token = container.querySelector('[data-composer-token="plugin"]');
    expect(token?.textContent).toBe("#jianying");
    expect(token?.className).toContain("composer-token-plugin");
  });

  it("shows the friendly plugin name with the raw #id alias in the menu while still inserting the #id token", () => {
    fill("#");
    const jianying = options().find((option) => option.getAttribute("data-command-label") === "#jianying")!;
    expect(jianying.querySelector(".truncate")?.textContent).toBe(t("videoAssembly.app.jianying.name"));
    expect(jianying.querySelector("[data-command-alias]")?.textContent).toBe("#jianying");
    const plain = options().find((option) => option.getAttribute("data-command-label") === "#automata-playwright")!;
    expect(plain.querySelector("[data-command-alias]")).toBeNull();
  });

  it("picking a plugin from the / menu inserts the same #plugin token, and a # skill name stays plain", () => {
    const fromSlash = fill("use /");
    const plugin = options().find((option) => option.getAttribute("data-command-label") === "#jianying");
    expect(plugin).toBeTruthy();
    flushSync(() => plugin!.click());
    expect(fromSlash.value).toBe("use #jianying ");
    expect(container.querySelector('[data-composer-token="plugin"]')?.textContent).toBe("#jianying");

    restoreComposerDraft(draftId, { text: "", attachments: [] });
    fill("#stan");
    // Skills are not listed under #, and an unknown/invalid token is never coloured.
    expect(options()).toEqual([]);
    restoreComposerDraft(draftId, { text: "", attachments: [] });
    const input = fill("use #unknown /not-a-skill");
    expect(input.value).toBe("use #unknown /not-a-skill");
    expect(container.querySelector("[data-composer-token]")).toBeNull();
  });

  it("opens nothing for a mid-word # and dismisses an open # menu with Escape", () => {
    fill("open notes#jian");
    expect(options()).toEqual([]);
    const input = fill("#");
    expect(options()).toHaveLength(2);
    flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(options()).toEqual([]);
  });

});