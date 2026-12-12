import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MengPeachAvatar } from "./MengPeachAvatar";

describe("MengPeachAvatar", () => {
  it("draws the layered mascot with both eyes and the mouth", () => {
    const html = renderToStaticMarkup(createElement(MengPeachAvatar, { size: 72 }));
    expect(html).toContain("data-meng-peach");
    expect(html).toContain("data-peach-eye=\"left\"");
    expect(html).toContain("data-peach-eye=\"right\"");
    expect(html).toContain("data-peach-mouth=\"rest\"");
    expect(html).toContain("meng-peach-float");
    expect(html).toContain('role="button"');
  });

  it("switches the mouth to the speaking cycle and can be a non-interactive avatar", () => {
    const html = renderToStaticMarkup(createElement(MengPeachAvatar, { size: 32, speaking: true, interactive: false }));
    expect(html).toContain("data-peach-mouth=\"talking\"");
    expect(html).toContain("meng-peach-talk");
    expect(html).not.toContain('role="button"');
  });

  it("shows listening and thinking states through the same component", () => {
    expect(renderToStaticMarkup(createElement(MengPeachAvatar, { state: "listening" }))).toContain("meng-peach-listen");
    expect(renderToStaticMarkup(createElement(MengPeachAvatar, { state: "thinking" }))).toContain("meng-peach-dots");
  });
});
