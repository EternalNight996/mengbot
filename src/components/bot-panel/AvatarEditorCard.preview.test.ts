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
  it("shows 守夜 in the hero preview and in the selected first tile, never a static logo", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {} }));
    // The hero and the pressed first tile are both the owl the helper wears now; the deer tile still previews the deer.
    expect(html.match(/data-meng-mascot="owl"/g)).toHaveLength(2);
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Edit avatar"');
    expect(html).toContain('aria-pressed="true" aria-label="Use the 守夜 body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the Cursor body"');
    expect(stops(html)).toContain("#e78531");
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-deer-avatar");
    expect(html).not.toContain("data-meng-peach");
    expect(html).not.toContain("mascot-base");
  });

  it("draws a recoloured default helper's hero as the blue owl, pressing 守夜 and never the old Cursor cell", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "blue" }));
    expect(html.match(/data-meng-mascot="owl"/g)).toHaveLength(2);
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
    expect(html).toContain('aria-pressed="true" aria-label="Use the 守夜 body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the Cursor body"');
    expect(stops(html)).toContain("#377fe6");
    expect(stops(html)).not.toContain("#e78531");
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-peach");
  });

  it("presses 守夜 and no colour chip for a helper record that stored the deer", () => {
    // The release that shipped the deer saved it on the helper's record; the panel draws the official owl, so the pressed
    // tile and the colour row must say so too.
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "orange", mascotBody: "deer" }));
    expect(html.match(/data-meng-mascot="owl"/g)).toHaveLength(2);
    expect(html).toContain('aria-pressed="true" aria-label="Use the 守夜 body"');
    expect(html).not.toContain('aria-pressed="true" aria-label="Use the Deer body"');
    expect(html).not.toMatch(/aria-pressed="true"[^>]*data-mascot-color/);
    expect(html).toContain('data-mascot-color="orange"');
  });

  it("returns to the custom mascot path once MengBot has a body of its own, while keeping 守夜 as a first option", () => {
    const html = renderHeroAndEditor(makeBot({ defaultBot: {}, color: "blue", mascotBody: "star" }));
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-deer-avatar");
    expect(html).not.toContain("data-meng-peach");
    expect(html).toContain('aria-pressed="true" aria-label="Use the Star body"');
    expect(html).toContain('aria-pressed="false" aria-label="Use the 守夜 body"');
    // Only the unpressed Deer tile still previews the deer; the pressed Star hero and the 守夜 tile are the owl/star.
    expect(html.match(/data-meng-mascot="deer"/g)).toHaveLength(1);
  });
});
