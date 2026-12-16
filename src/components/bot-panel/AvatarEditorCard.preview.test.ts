import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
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

const stops = (html: string) => [...html.matchAll(/stop-color="([^"]+)"/g)].map((match) => match[1]!.toLowerCase());

describe("compact avatar editor for the built-in MengBot", () => {
  it("shows the owl mark in the hero preview and the selected first Deer tile as the deer, never a static logo", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {} }));
    // The hero is the bot's own avatar (the helper's owl mark); the first body tile still previews the deer it offers.
    expect(html.match(/data-default-mascot="owl"/g)).toHaveLength(1);
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Edit avatar"');
    expect(html).toContain('aria-pressed="true" aria-label="Use the Deer body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the Cursor body"');
    expect(stops(html)).toContain("#e78531");
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-deer-avatar");
    expect(html).not.toContain("data-meng-peach");
    expect(html).not.toContain("mascot-base");
  });

  it("draws a recoloured default helper's hero as the owl and its Deer tile in blue, pressing Deer and never the old Cursor cell", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "blue" }));
    expect(html.match(/data-default-mascot="owl"/g)).toHaveLength(1);
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
    expect(html).toContain('aria-pressed="true" aria-label="Use the Deer body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the Cursor body"');
    expect(stops(html)).toContain("#377fe6");
    expect(stops(html)).not.toContain("#e78531");
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-peach");
  });

  it("returns to the custom mascot path once MengBot has a body of its own, while keeping Deer as a first option", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "blue", mascotBody: "star" }));
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-deer-avatar");
    expect(html).not.toContain("data-meng-peach");
    expect(html).toContain('aria-pressed="true" aria-label="Use the Star body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the Deer body"');
    // Only the unpressed Deer tile still previews the deer.
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
  });
});
