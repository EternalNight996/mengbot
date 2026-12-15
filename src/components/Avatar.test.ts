import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  BotAvatar,
  MengAvatar,
  resolveBotAvatarOutcome,
  type BotAvatarProps,
  type MengAvatarProps,
} from "./Avatar";
import { DEFAULT_MASCOT_BODY, MASCOT_BODIES } from "../../shared/mascot-bodies";

const render = (props: Partial<MengAvatarProps>) =>
  renderToStaticMarkup(createElement(MengAvatar, { color: "green", animated: false, ...props }));

const renderBot = (bot: Partial<BotAvatarProps["bot"]>) =>
  renderToStaticMarkup(
    createElement(BotAvatar, { bot: { color: "green", ...bot }, animated: false }),
  );

describe("MengAvatar body", () => {
  it("wears the shipped body when no body is given", () => {
    expect(render({})).toContain(MASCOT_BODIES[DEFAULT_MASCOT_BODY].fit);
  });

  it("wears the body it is given", () => {
    // hexagon is only a classic mascot body: "star" also names a Dreamy carved body, which MengAvatar resolves first.
    const markup = render({ bodyId: "hexagon" });
    expect(markup).toContain(MASCOT_BODIES.hexagon.fit);
  });

  it("falls back to the shipped body for an unknown body", () => {
    // SAFETY: "hexagram" is deliberately not a MascotBodyId, to exercise the runtime fallback for persisted or streamed
    // data.
    expect(render({ bodyId: "hexagram" as MengAvatarProps["bodyId"] })).toContain(
      MASCOT_BODIES[DEFAULT_MASCOT_BODY].fit,
    );
  });

  it("paints the body with the per-bot gradient, never a flat black fill", () => {
    const markup = render({ bodyId: "circle" });
    expect(markup).not.toContain('fill="#000000"');
    expect(markup).not.toContain("{{GRADIENT}}");
    expect(markup).toContain("url(#");
  });
});

describe("mascot facial feature colors", () => {
  it.each(["white", "black"] as const)("uses %s for both eyes and mouth on every body type", (mascotFaceColor) => {
    const ink = mascotFaceColor === "white" ? "#ffffff" : "#000000";
    for (const mascotBody of ["deer", "cursor", "star", "pumpkin", "vampire"] as const) {
      for (const color of ["green", "chrome"] as const) {
        const markup = renderBot({ color, mascotBody, mascotFaceColor });
        expect(markup).toContain(`fill="${ink}"`);
        expect(markup).toContain(`stroke="${ink}"`);
        expect(markup).not.toContain('visibility="hidden"');
      }
    }
  });

  it("keeps default inks when an override is reset or comes from an older profile", () => {
    expect(renderBot({ color: "chrome", mascotFaceColor: null })).toContain('stroke="#1E2833"');
    expect(renderBot({ mascotBody: "pumpkin" })).toContain('stroke="#0d0a10"');
    expect(renderBot({})).toContain('stroke="#ffffff"');
  });

  it("does not paint features over an uploaded image", () => {
    const markup = renderBot({ mascotFaceColor: "black", avatarUrl: "/api/attachments/photo.png", avatarCrop: "circle" });
    expect(markup).toContain("<img");
    expect(markup).not.toContain("<svg");
  });
});

describe("BotAvatar's two avatar outcomes", () => {
  it("zooms and positions a custom image inside its crop", () => {
    const markup = renderBot({
      avatarUrl: "/api/attachments/cat.webp",
      avatarCrop: "circle",
      avatarZoom: 2,
      avatarFocusX: 0.25,
      avatarFocusY: 0.75,
    });
    expect(markup).toContain("scale(2)");
    expect(markup).toContain("25% 75%");
    expect(markup).toContain("border-radius:50%");
  });

  it("renders a flat cropped image for circle/rounded/square, with no mascot at all", () => {
    const markup = renderBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: "circle" });
    expect(markup).toContain("<img");
    expect(markup).not.toContain("<svg");
  });

  it("shows the image as it is, with no mascot face painted on it", () => {
    const markup = renderBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: "square" });
    expect(markup).toContain("border-radius:0");
    expect(markup).toContain("<img");
    expect(markup).not.toContain("<image");
    expect(markup).not.toContain("radialGradient");
  });

  it("renders the gradient mascot when the crop is mascot, image or not", () => {
    const markup = renderBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: "mascot" });
    expect(markup).not.toContain("<img");
    expect(markup).toContain("<svg");
  });

  it("falls back to the gradient mascot when a flat crop has no valid image", () => {
    const markup = renderBot({ avatarUrl: undefined, avatarCrop: "circle" });
    expect(markup).not.toContain("<img");
    expect(markup).toContain("<svg");
  });
});

describe("BotAvatar for the built-in MengBot", () => {
  const renderMeng = (bot: Partial<BotAvatarProps["bot"]> = {}) => renderBot({ defaultBot: {}, color: "chrome", ...bot });
  const stops = (markup: string) => [...markup.matchAll(/stop-color="([^"]+)"/g)].map((match) => match[1]!.toLowerCase());
  const ORANGE = ["#f4c8a2", "#e78531", "#864d1c"];

  it("draws the new orange deer mascot as a live gradient SVG, never the official logo image or the legacy peach", () => {
    const markup = renderMeng();
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).toContain("<svg");
    expect(stops(markup)).toEqual(ORANGE);
    // Antlers/ears/coat come from the deer silhouette, painted with this instance's gradient.
    expect(markup).toMatch(/stroke="url\(#[^)]+-grad\)"/);
    expect(markup).toContain(MASCOT_BODIES.deer.clip);
    expect(markup).not.toContain("{{GRADIENT}}");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("<image");
    expect(markup).not.toContain("data-meng-deer-avatar");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).not.toContain("mascot-base");
  });

  it("uses the requested size and accessible label", () => {
    const markup = renderToStaticMarkup(createElement(BotAvatar, { bot: { defaultBot: {}, color: "orange", mascotBody: "deer", name: "参谋长" }, size: 64 }));
    expect(markup).toContain('width="64px"');
    expect(markup).toContain('height="64px"');
    expect(markup).toContain('aria-label="参谋长"');
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).toContain("meng-avatar-float");
    expect(markup).not.toContain("app-icon.svg");
  });

  it("keeps the deer mascot while an uploaded picture exists but the mascot crop is active", () => {
    const markup = renderMeng({ name: "MengBot", avatarUrl: "/api/attachments/cat.webp", avatarCrop: "mascot" });
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).not.toContain("/api/attachments/cat.webp");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).not.toContain("mascot-base");
  });

  it("still shows a flat-cropped uploaded picture instead of the mascot", () => {
    for (const avatarCrop of ["circle", "rounded", "square"] as const) {
      const markup = renderMeng({ avatarUrl: "/api/attachments/cat.webp", avatarCrop });
      expect(markup).toContain('src="/api/attachments/cat.webp"');
      expect(markup).not.toContain("data-meng-mascot");
      expect(markup).not.toContain("<svg");
      expect(markup).not.toContain("app-icon.svg");
    }
  });

  it("recolours the same deer for every chosen colour instead of staying fixed orange or falling back to the logo", () => {
    const cases = [
      { color: "blue" as const, middle: "#377fe6" },
      { color: "pink" as const, middle: "#d84f8b" },
      { color: "green" as const, middle: "#009957" },
      { color: "purple" as const, middle: "#8057c8" },
    ];
    const seen = new Set<string>();
    for (const { color, middle } of cases) {
      const markup = renderMeng({ name: "MengBot", color });
      expect(markup, color).toContain('data-meng-mascot="deer"');
      const gradient = stops(markup);
      expect(gradient, color).toHaveLength(3);
      expect(gradient[1], color).toBe(middle);
      seen.add(gradient.join("|"));
      for (const banned of ["app-icon.svg", "<img", "<image", "data-meng-peach", "mascot-base", "data-meng-deer-avatar"]) expect(markup, color).not.toContain(banned);
    }
    expect(seen.size).toBe(cases.length);
    expect(seen.has(ORANGE.join("|"))).toBe(false);
    // An explicitly stored new default is the same orange deer.
    expect(stops(renderMeng({ color: "orange", mascotBody: "deer" }))).toEqual(ORANGE);
  });

  it("keeps chrome as an explicit choice: a chosen chrome deer draws in chrome, not the legacy orange", () => {
    const chromeDeer = renderMeng({ name: "MengBot", color: "chrome", mascotBody: "deer" });
    expect(chromeDeer).toContain('data-meng-mascot="deer"');
    expect(stops(chromeDeer)).toEqual(["#f1f4f7", "#aeb8c3", "#66717e"]);
    expect(chromeDeer).not.toContain("app-icon.svg");
  });

  it("passes expression state and explicit face ink straight through to the deer engine", () => {
    const markup = renderToStaticMarkup(createElement(BotAvatar, { bot: { name: "MengBot", defaultBot: {}, color: "orange", mascotBody: "deer", mascotFaceColor: "black" }, state: "proud", animated: false }));
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).toContain('fill="#000000"');
    expect(markup).toContain('stroke="#000000"');
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
  });

  it("lets MengBot wear a mascot body its person chose, in their colour", () => {
    const markup = renderMeng({ color: "blue", mascotBody: "hexagon" });
    expect(markup).not.toContain('data-meng-mascot="deer"');
    expect(markup).toContain('data-meng-mascot="hexagon"');
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).toContain(MASCOT_BODIES.hexagon.fit);
    expect(stops(markup)[1]).toBe("#377fe6");
  });

  it("leaves ordinary bots on the vector mascot path, including a chrome cursor with no stale logo portrait", () => {
    const ordinary = renderBot({ color: "blue", mascotBody: "hexagon" });
    expect(ordinary).not.toContain('data-meng-mascot="deer"');
    expect(ordinary).toContain(MASCOT_BODIES.hexagon.fit);

    const chromeCursor = renderBot({ color: "chrome", mascotBody: "cursor" });
    expect(chromeCursor).not.toContain('data-meng-mascot="deer"');
    expect(chromeCursor).toContain('data-meng-mascot="cursor"');
    expect(chromeCursor).toContain("<svg");
    expect(chromeCursor).not.toContain("<image");
    expect(chromeCursor).not.toContain("<img");
    expect(chromeCursor).not.toContain("app-icon.svg");
    expect(stops(chromeCursor)).toEqual(["#f1f4f7", "#aeb8c3", "#66717e"]);
    expect(chromeCursor).toContain('stroke="#1E2833"');

    // The deer is a regular body any bot may choose too.
    const pinkDeer = renderBot({ color: "pink", mascotBody: "deer" });
    expect(pinkDeer).toContain('data-meng-mascot="deer"');
    expect(stops(pinkDeer)[1]).toBe("#d84f8b");
  });
});

describe("resolveBotAvatarOutcome", () => {
  // imageFailed is set by the <img>'s onError, which renderToStaticMarkup never fires, so the decision is a pure
  // function.
  it("falls back to the gradient mascot for an image that failed to load", () => {
    expect(
      resolveBotAvatarOutcome({ avatarCrop: "circle", hasUrl: true, imageFailed: true }),
    ).toBe("gradientMascot");
  });

  it("renders a good flat image flat", () => {
    expect(
      resolveBotAvatarOutcome({ avatarCrop: "rounded", hasUrl: true, imageFailed: false }),
    ).toBe("flatImage");
  });

  it("keeps the mascot crop on the gradient mascot even with a loaded image", () => {
    expect(
      resolveBotAvatarOutcome({ avatarCrop: "mascot", hasUrl: true, imageFailed: false }),
    ).toBe("gradientMascot");
  });

  it("falls back to the gradient mascot when there is no image at all", () => {
    expect(
      resolveBotAvatarOutcome({ avatarCrop: "square", hasUrl: false, imageFailed: false }),
    ).toBe("gradientMascot");
  });
});
