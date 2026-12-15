import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MENG_DEER_AVATAR_SRC, MengDeerAvatar, wearsOfficialDeerMark } from "./MengDeerAvatar";

const render = (props: Parameters<typeof MengDeerAvatar>[0]) => renderToStaticMarkup(createElement(MengDeerAvatar, props));

describe("MengDeerAvatar", () => {
  it("renders the shipped official app icon as a sized, labeled image, never the legacy peach layers", () => {
    const html = render({ size: 72, label: "参谋长", animated: false });
    expect(MENG_DEER_AVATAR_SRC).toBe("/app-icon.svg");
    expect(html).toContain('data-meng-deer-avatar=""');
    expect(html).toContain('src="/app-icon.svg"');
    expect(html).toContain('alt="参谋长"');
    expect(html).toContain('width="72"');
    expect(html).toContain('height="72"');
    expect(html).toContain("object-contain");
    expect(html).not.toContain("data-meng-peach");
    expect(html).not.toContain("mascot-base");
  });

  it("floats only when animated, and exposes the click target only when interactive", () => {
    const still = render({ animated: false });
    expect(still).not.toContain("meng-avatar-float");
    expect(still).not.toContain('role="button"');
    expect(still).not.toContain("tabindex=");

    const spinning = render({ interactive: true, label: "MengBot" });
    expect(spinning).toContain("meng-avatar-float");
    expect(spinning).toContain('role="button"');
    expect(spinning).toContain('tabindex="0"');
    expect(spinning).toContain('aria-label="MengBot"');
    expect(spinning).not.toContain("meng-peach-spin");
  });
});

describe("wearsOfficialDeerMark", () => {
  it("is the built-in MengBot's default look, regardless of colour, expression or ink", () => {
    const chromeDefault = { defaultBot: {}, color: "chrome", mascotExpression: null, mascotFaceColor: null };
    const recoloured = { defaultBot: { person: "ada@example.test" }, color: "blue", mascotExpression: "proud" };
    expect(wearsOfficialDeerMark(chromeDefault)).toBe(true);
    expect(wearsOfficialDeerMark(recoloured)).toBe(true);
    expect(wearsOfficialDeerMark({ defaultBot: {}, mascotBody: null })).toBe(true);
  });

  it("is ignored while a flat crop shows the uploaded picture, but not when the picture is hidden by the mascot crop", () => {
    const stored = { defaultBot: {}, color: "chrome", avatarUrl: "/api/attachments/photo.png" };
    expect(wearsOfficialDeerMark({ ...stored, avatarCrop: "mascot" })).toBe(true);
    expect(wearsOfficialDeerMark(stored)).toBe(true);
    expect(wearsOfficialDeerMark({ ...stored, avatarCrop: "circle" })).toBe(false);
    expect(wearsOfficialDeerMark({ ...stored, avatarCrop: "rounded" })).toBe(false);
  });

  it("steps aside for a chosen mascot body, seasonal dress-up, and every ordinary bot", () => {
    expect(wearsOfficialDeerMark({ defaultBot: {}, mascotBody: "star" })).toBe(false);
    expect(wearsOfficialDeerMark({ defaultBot: {}, mascotBody: "cursor" })).toBe(false);
    expect(wearsOfficialDeerMark({ defaultBot: {} }, true)).toBe(false);
    expect(wearsOfficialDeerMark({})).toBe(false);
    const chromeCursor = { color: "chrome", mascotBody: "cursor" };
    expect(wearsOfficialDeerMark(chromeCursor)).toBe(false);
  });
});
