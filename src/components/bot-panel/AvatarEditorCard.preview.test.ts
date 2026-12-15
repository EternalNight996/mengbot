import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { MENG_DEER_AVATAR_SRC } from "../MengDeerAvatar";
import { PanelHero } from "./PanelHero";
import { AvatarEditorCard } from "./AvatarEditorCard";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "meng",
    threadId: "thread-meng",
    name: "小梦",
    title: "参谋长",
    description: "",
    notifications: true,
    color: "chrome",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

/** The compact settings view: the hero avatar sits above the popover that AvatarEditorCard renders. */
function renderHeroAndEditor(bot: Bot): string {
  return renderToStaticMarkup(
    createElement(
      StoreProvider,
      null,
      createElement(
        "div",
        null,
        createElement(PanelHero, { bot, activeState: "idle", patch: () => {}, editorOpen: true, onToggleEditor: () => {} }),
        createElement(AvatarEditorCard, { bot, activeState: "idle", onPatch: () => {}, onClose: () => {} }),
      ),
    ),
  );
}

describe("compact avatar editor for the built-in MengBot", () => {
  it("shows the official deer mark in both the hero preview and the selected first tile", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {} }));
    expect(MENG_DEER_AVATAR_SRC).toBe("/app-icon.svg");
    expect(html.match(/data-meng-deer-avatar/g)).toHaveLength(2);
    expect(html).toContain('src="/app-icon.svg"');
    expect(html).toContain('aria-label="Edit avatar"');
    expect(html).toContain('aria-pressed="true" aria-label="Use the Cursor body"');
    expect(html).not.toContain("data-meng-peach");
    expect(html).not.toContain("mascot-base");
  });

  it("returns to the custom mascot path once MengBot has a body of its own", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "blue", mascotBody: "star" }));
    expect(html).not.toContain("data-meng-deer-avatar");
    expect(html).not.toContain("data-meng-peach");
    expect(html).toContain('aria-pressed="true" aria-label="Use the Star body"');
  });
});
