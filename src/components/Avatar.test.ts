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
import { MENG_COLORS } from "@/lib/mascot";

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

describe("MengAvatar's owl look (the built-in helper's own)", () => {
  it("keeps the design's flat crop in a small slot, where the exported drawing is the one that reads", () => {
    const markup = render({ color: "orange", bodyId: "owl", defaultMascot: true, size: 28 });
    expect(markup).toContain('data-default-mascot="owl"');
    expect(markup).toContain('data-mengbot-mascot="simple"');
    expect(markup).not.toContain("data-meng-mascot");
    expect(markup).not.toContain(MASCOT_BODIES.owl.clip);
  });

  it("draws the same owl through the mascot engine in a bigger slot, so expression, colour and face colour apply", () => {
    const markup = render({ color: "orange", bodyId: "owl", defaultMascot: true, size: 64 });
    expect(markup).not.toContain("data-default-mascot");
    expect(markup).toContain('data-meng-mascot="owl"');
    expect(markup).toContain(MASCOT_BODIES.owl.clip);
    expect(markup).toContain('data-meng-owl-face="discs"');
    expect(markup).toContain('data-meng-owl-face="beak"');
  });

  it("keeps drawing the body it is given in a slot that previews bodies, orange deer included", () => {
    const markup = render({ color: "orange", bodyId: "deer" });
    expect(markup).not.toContain("data-default-mascot");
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).toContain(MASCOT_BODIES.deer.clip);
  });

  it("keeps the slot's own size and accessible label", () => {
    const markup = render({ size: 64, label: "小梦", bodyId: "owl", defaultMascot: true });
    expect(markup).toContain('width="64px"');
    expect(markup).toContain('aria-label="小梦"');
    expect(markup).toContain('data-meng-mascot="owl"');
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

  /** The official look in each shape a record can arrive in: no body from before bodies existed, the owl it ships with,
   * or the deer releases up to beta.24 gave it. */
  const OFFICIAL_LOOKS: Array<Partial<BotAvatarProps["bot"]>> = [
    {},
    { mascotBody: null },
    { mascotBody: "owl" },
    { color: "orange", mascotBody: "owl" },
    { mascotBody: "deer" },
    { color: "orange", mascotBody: "deer" },
  ];

  it("draws 守夜 for the helper's own look, whatever body an older record carries", () => {
    for (const bot of OFFICIAL_LOOKS) {
      const markup = renderMeng(bot);
      expect(markup, JSON.stringify(bot)).toContain('data-meng-mascot="owl"');
      expect(markup, JSON.stringify(bot)).toContain(MASCOT_BODIES.owl.clip);
      expect(markup, JSON.stringify(bot)).not.toContain(MASCOT_BODIES.deer.clip);
      expect(markup, JSON.stringify(bot)).not.toContain("{{GRADIENT}}");
      expect(markup, JSON.stringify(bot)).not.toContain("<img");
      expect(markup, JSON.stringify(bot)).not.toContain("<image");
      expect(markup, JSON.stringify(bot)).not.toContain("app-icon.svg");
      expect(markup, JSON.stringify(bot)).not.toContain("data-meng-deer-avatar");
      expect(markup, JSON.stringify(bot)).not.toContain("data-meng-peach");
      expect(markup, JSON.stringify(bot)).not.toContain("mascot-base");
    }
  });

  it("keeps the design's flat crop in a small slot, and its label", () => {
    const markup = renderToStaticMarkup(createElement(BotAvatar, { bot: { defaultBot: {}, color: "orange", mascotBody: "deer", name: "参谋长" }, size: 28 }));
    expect(markup).toContain('aria-label="参谋长"');
    expect(markup).toContain('data-default-mascot="owl"');
    expect(markup).toContain('data-mengbot-mascot="simple"');
    expect(markup).not.toContain("data-meng-mascot");
    expect(markup).not.toContain("app-icon.svg");
  });

  it("uses the requested size and accessible label above the flat-crop threshold", () => {
    const markup = renderToStaticMarkup(createElement(BotAvatar, { bot: { defaultBot: {}, color: "orange", mascotBody: "deer", name: "参谋长" }, size: 64 }));
    expect(markup).toContain('width="64px"');
    expect(markup).toContain('height="64px"');
    expect(markup).toContain('aria-label="参谋长"');
    expect(markup).toContain('data-meng-mascot="owl"');
    // A mascot body, not the flat crop: it floats at idle like every other animated mascot.
    expect(markup).toContain("meng-avatar-float");
    expect(markup).not.toContain("app-icon.svg");
  });

  it("keeps the owl while an uploaded picture exists but the mascot crop is active", () => {
    const markup = renderMeng({ name: "MengBot", avatarUrl: "/api/attachments/cat.webp", avatarCrop: "mascot" });
    expect(markup).toContain('data-meng-mascot="owl"');
    expect(markup).not.toContain("/api/attachments/cat.webp");
    expect(markup).not.toContain("app-icon.svg");
    expect(markup).not.toContain("data-meng-peach");
    expect(markup).not.toContain("mascot-base");
  });

  it("still shows a flat-cropped uploaded picture instead of the mark", () => {
    for (const avatarCrop of ["circle", "rounded", "square"] as const) {
      const markup = renderMeng({ avatarUrl: "/api/attachments/cat.webp", avatarCrop });
      expect(markup).toContain('src="/api/attachments/cat.webp"');
      expect(markup).not.toContain("data-meng-mascot");
      expect(markup).not.toContain("data-default-mascot");
      expect(markup).not.toContain("<svg");
      expect(markup).not.toContain("app-icon.svg");
    }
  });

  it("repaints the owl with every stored colour, and with the body its person chose instead", () => {
    for (const color of ["blue", "pink", "green", "purple"] as const) {
      const markup = renderMeng({ name: "MengBot", color });
      expect(markup, color).toContain('data-meng-mascot="owl"');
      // The owl is a real mascot body: the colour picker paints it, exactly as it paints the deer.
      expect(stops(markup), color).toHaveLength(3);
      expect(stops(markup)[1], color).toBe(MENG_COLORS[color].toLowerCase());
      for (const banned of ["app-icon.svg", "<img", "<image", "data-meng-peach", "mascot-base", "data-meng-deer-avatar"]) expect(markup, color).not.toContain(banned);
    }
    const chosen = renderMeng({ color: "blue", mascotBody: "hexagon" });
    expect(chosen).not.toContain('data-meng-mascot="owl"');
    expect(chosen).toContain('data-meng-mascot="hexagon"');
    expect(stops(chosen)[1]).toBe("#377fe6");
  });

  it("reads an explicitly stored deer as the official look too, so a legacy chrome record draws the owl", () => {
    const chromeDeer = renderMeng({ name: "MengBot", color: "chrome", mascotBody: "deer" });
    expect(chromeDeer).toContain('data-meng-mascot="owl"');
    expect(chromeDeer).not.toContain('data-meng-mascot="deer"');
    expect(chromeDeer).not.toContain("app-icon.svg");
  });

  it("still draws the deer, with the state and face ink chosen, for a bot that is not the helper", () => {
    const markup = renderToStaticMarkup(createElement(BotAvatar, { bot: { name: "Deer Bot", color: "orange", mascotBody: "deer", mascotFaceColor: "black" }, state: "proud", animated: false }));
    expect(markup).toContain('data-meng-mascot="deer"');
    expect(markup).not.toContain("data-default-mascot");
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
