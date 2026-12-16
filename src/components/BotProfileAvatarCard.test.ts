import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { MASCOT_BODY_IDS, MASCOT_BODIES } from "../../shared/mascot-bodies";
import { HALLOWEEN_BODIES, HALLOWEEN_BODY_IDS } from "../../shared/halloween-bodies";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Meng",
    title: "Meng",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function renderCard(bot: Bot) {
  return renderToStaticMarkup(
    createElement(
      StoreProvider,
      null,
      createElement(BotProfileAvatarCard, {
        bot,
        activeState: "idle",
        mascotMotion: null,
        onPatch: vi.fn(),
      }),
    ),
  );
}

describe("BotProfileAvatarCard body picker", () => {
  it("renders one option per body catalog entry, labeled by name", () => {
    const markup = renderCard(makeBot());

    expect(markup).toContain(">Body<");
    for (const id of MASCOT_BODY_IDS) {
      expect(markup).toContain(`aria-label="Use the ${MASCOT_BODIES[id].name} body"`);
    }
  });

  it("offers the Halloween bodies in their own row", () => {
    const markup = renderCard(makeBot({ mascotBody: "witch" }));

    expect(markup).toContain(">Halloween<");
    for (const id of HALLOWEEN_BODY_IDS) {
      expect(markup).toContain(`aria-label="Use the ${HALLOWEEN_BODIES[id].name} body"`);
    }
    expect(markup).toContain(`aria-pressed="true" aria-label="Use the ${HALLOWEEN_BODIES.witch.name} body"`);
  });

  it("marks the current body pressed and the rest unpressed, defaulting to cursor", () => {
    const markup = renderCard(makeBot());

    expect(markup).toContain(`aria-pressed="true" aria-label="Use the ${MASCOT_BODIES.cursor.name} body"`);
    expect(markup).toContain(`aria-pressed="false" aria-label="Use the ${MASCOT_BODIES.star.name} body"`);
  });

  it("reflects an explicitly chosen body", () => {
    const markup = renderCard(makeBot({ mascotBody: "star" }));

    expect(markup).toContain(`aria-pressed="true" aria-label="Use the ${MASCOT_BODIES.star.name} body"`);
    expect(markup).toContain(`aria-pressed="false" aria-label="Use the ${MASCOT_BODIES.cursor.name} body"`);
  });

  it("offers zoom and drag framing for a custom image", () => {
    const markup = renderCard(makeBot({
      avatarUrl: "/api/attachments/cat.webp",
      avatarCrop: "circle",
      avatarZoom: 1.5,
    }));
    expect(markup).toContain('aria-label="Zoom avatar"');
    expect(markup).toContain("Drag the picture to reposition it");
    expect(markup).toContain("150%");
    expect(markup).toContain("Reset framing");
  });

  it("hides zoom controls for the mascot", () => {
    const markup = renderCard(makeBot());
    expect(markup).not.toContain('aria-label="Zoom avatar"');
  });

  it("hides the body picker for flat crops that have no mascot to wear one", () => {
    const markup = renderCard(makeBot({ avatarCrop: "circle" }));

    expect(markup).not.toContain(">Body<");
    expect(markup).not.toContain(`aria-label="Use the ${MASCOT_BODIES.cursor.name} body"`);
  });

  it("hides the body picker for every flat crop, not just circle", () => {
    for (const crop of ["rounded", "square"] as const) {
      const markup = renderCard(makeBot({ avatarCrop: crop }));

      expect(markup).not.toContain(">Body<");
    }
  });
});

describe("BotProfileAvatarCard for the built-in MengBot", () => {
  const stops = (markup: string) => [...markup.matchAll(/stop-color="([^"]+)"/g)].map((match) => match[1]!.toLowerCase());
  const deerMarks = (markup: string) => markup.match(/data-meng-mascot="deer"/g) ?? [];
  const owlMarks = (markup: string) => markup.match(/data-default-mascot="owl"/g) ?? [];
  const pressed = (id: keyof typeof MASCOT_BODIES) => `aria-pressed="true" aria-label="Use the ${MASCOT_BODIES[id].name} body"`;
  const unpressed = (id: keyof typeof MASCOT_BODIES) => `aria-pressed="false" aria-label="Use the ${MASCOT_BODIES[id].name} body"`;

  it("puts Deer first and presses it for the helper's default look: the large preview is the owl mark, the ten expression previews and the deer tile are the deer", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "chrome" }));
    expect(MASCOT_BODY_IDS[0]).toBe("deer");
    // The large preview is the bot's own avatar, and the helper's own look is the owl mark; the body tiles and the ten
    // expression previews below still draw the body they preview.
    expect(owlMarks(markup)).toHaveLength(1);
    expect(deerMarks(markup)).toHaveLength(11);
    expect(markup).toContain(pressed("deer"));
    expect(markup).toContain(unpressed("cursor"));
    expect(markup).toContain('aria-label="Use the Deer body"');
    expect(stops(markup)).toContain("#e78531");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("data-meng-deer-avatar");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).not.toContain("mascot-base");
  });

  it("recolors the expression previews and the deer tile when only the colour changed, while the owl mark keeps its brand hexes", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "blue" }));
    expect(owlMarks(markup)).toHaveLength(1);
    expect(deerMarks(markup)).toHaveLength(11);
    expect(markup).toContain(pressed("deer"));
    expect(markup).toContain(unpressed("cursor"));
    const colors = new Set(stops(markup));
    expect(colors.has("#377fe6")).toBe(true);
    expect(colors.has("#e78531")).toBe(false);
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
  });

  it("presses the chosen body instead of the deer, still keeping Deer as an available first option", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "blue", mascotBody: "hexagon" }));
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-deer-avatar");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).toContain(MASCOT_BODIES.hexagon.fit);
    expect(markup).toContain(pressed("hexagon"));
    expect(markup).toContain(unpressed("deer"));
    expect(markup).toContain(unpressed("cursor"));
    // Only the unpressed Deer tile still shows what choosing it would bring back.
    expect(deerMarks(markup)).toHaveLength(1);
  });

  it("still shows an uploaded picture with a flat crop instead of the deer", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "chrome", avatarUrl: "/api/attachments/cat.webp", avatarCrop: "circle" }));
    expect(markup).toContain('src="/api/attachments/cat.webp"');
    expect(markup).not.toContain("data-meng-mascot");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-deer-avatar");
  });
});
