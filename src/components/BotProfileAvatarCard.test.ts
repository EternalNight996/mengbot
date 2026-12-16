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
  const owlMarks = (markup: string) => markup.match(/data-meng-mascot="owl"/g) ?? [];
  const deerMarks = (markup: string) => markup.match(/data-meng-mascot="deer"/g) ?? [];
  const pressed = (id: keyof typeof MASCOT_BODIES) => `aria-pressed="true" aria-label="Use the ${MASCOT_BODIES[id].name} body"`;
  const unpressed = (id: keyof typeof MASCOT_BODIES) => `aria-pressed="false" aria-label="Use the ${MASCOT_BODIES[id].name} body"`;

  it("puts 守夜 first and presses it for the helper's default look: the large preview and all ten expression previews are the owl", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "chrome" }));
    expect(MASCOT_BODY_IDS[0]).toBe("owl");
    // The large preview, the ten expression previews and the pressed first tile are all the one owl the helper now wears.
    expect(owlMarks(markup)).toHaveLength(12);
    // Every other body tile (the deer's included) still draws the body it previews.
    expect(deerMarks(markup)).toHaveLength(1);
    expect(markup).toContain(pressed("owl"));
    expect(markup).toContain(unpressed("cursor"));
    expect(markup).toContain('aria-label="Use the 守夜 body"');
    expect(stops(markup)).toContain("#e78531");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("data-meng-deer-avatar");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).not.toContain("mascot-base");
  });

  it("recolors the preview, the expression previews and the pressed owl tile when only the colour changed", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "blue" }));
    expect(owlMarks(markup)).toHaveLength(12);
    expect(deerMarks(markup)).toHaveLength(1);
    expect(markup).toContain(pressed("owl"));
    expect(markup).toContain(unpressed("cursor"));
    const colors = new Set(stops(markup));
    expect(colors.has("#377fe6")).toBe(true);
    expect(colors.has("#e78531")).toBe(false);
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
  });

  it("presses the chosen body instead of the owl, still keeping 守夜 as an available first option", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "blue", mascotBody: "hexagon" }));
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-deer-avatar");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).toContain(MASCOT_BODIES.hexagon.fit);
    expect(markup).toContain(pressed("hexagon"));
    expect(markup).toContain(unpressed("owl"));
    expect(markup).toContain(unpressed("cursor"));
    // Only the unpressed 守夜 tile still shows what choosing it would bring back.
    expect(owlMarks(markup)).toHaveLength(1);
  });

  it("draws every expression tile with the body the preview shows, even for a helper record that stored the deer", () => {
    // A helper saved by a release that still shipped the deer: the preview is the official owl, so the ten expression
    // tiles must be the owl too — the grid can never disagree with the picture above it.
    const markup = renderCard(makeBot({ defaultBot: {}, color: "orange", mascotBody: "deer" }));

    expect(owlMarks(markup)).toHaveLength(12); // the large preview, ten expression tiles, the pressed 守夜 tile
    expect(deerMarks(markup)).toHaveLength(1); // only the deer body tile still previews the deer
    expect(markup).toContain(pressed("owl"));
    expect(markup).not.toContain(pressed("deer"));
  });

  it("paints the expression tiles with the chosen face colour, not the default cream", () => {
    const discFills = (markup: string) => {
      const fills: string[] = [];
      const marker = 'data-meng-owl-face="discs"';
      for (let at = markup.indexOf(marker); at !== -1; at = markup.indexOf(marker, at + marker.length)) {
        const slot = markup.slice(at, at + 320);
        fills.push(...[...slot.matchAll(/<circle[^>]*fill="([^"]+)"/g)].map((match) => match[1]!).slice(0, 2));
      }
      return fills;
    };

    for (const [faceColor, fill] of [["white", "#FFFFFF"], ["black", "#17102E"]] as const) {
      const markup = renderCard(makeBot({ defaultBot: {}, color: "orange", mascotBody: "deer", mascotFaceColor: faceColor }));
      const fills = discFills(markup);
      // The preview, the ten expression tiles and the 守夜 body tile all wear the chosen face plate.
      expect(fills, faceColor).toHaveLength(24);
      expect(new Set(fills), faceColor).toEqual(new Set([fill]));
    }
  });

  it("presses no colour chip while the official look shows the design's own plate", () => {
    const official = renderCard(makeBot({ defaultBot: {}, color: "orange", mascotBody: "deer" }));
    // The helper is drawn in 盘紫: no palette colour was chosen, so the orange chip must not look selected.
    expect(official).not.toMatch(/aria-pressed="true"[^>]*data-mascot-color/);
    expect(official).toContain('aria-pressed="false" data-mascot-color="orange"');

    // A colour the person actually picked is still pressed, and the helper then wears that palette instead of the plate.
    const chosen = renderCard(makeBot({ defaultBot: {}, color: "blue", mascotBody: "deer" }));
    expect(chosen).toContain('aria-pressed="true" data-mascot-color="blue"');
    expect(chosen).not.toContain('aria-pressed="true" data-mascot-color="orange"');
  });

  it("still shows an uploaded picture with a flat crop instead of the deer", () => {
    const markup = renderCard(makeBot({ defaultBot: {}, color: "chrome", avatarUrl: "/api/attachments/cat.webp", avatarCrop: "circle" }));
    expect(markup).toContain('src="/api/attachments/cat.webp"');
    expect(markup).not.toContain("data-meng-mascot");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-deer-avatar");
  });
});
