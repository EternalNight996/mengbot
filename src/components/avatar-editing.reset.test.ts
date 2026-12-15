import { describe, expect, it } from "vitest";

import { RESET_DEFAULT_BOT_MASCOT_PATCH, RESET_MASCOT_PATCH, mascotBodyPatch, mascotColorPatch, resetMascotPatch } from "./avatar-editing";

describe("resetMascotPatch", () => {
  it("returns the built-in MengBot to its default orange deer mascot, clearing every custom expression and ink choice", () => {
    const patch = resetMascotPatch({ defaultBot: {} });
    expect(patch).toEqual({ avatarCrop: "mascot", color: "orange", mascotExpression: null, mascotBody: "deer", mascotFaceColor: null });
    expect(patch).toBe(RESET_DEFAULT_BOT_MASCOT_PATCH);
    // JSON must carry every cleared key: an explicit deer replaces a custom body, never a missing key.
    expect(JSON.parse(JSON.stringify(patch))).toMatchObject({ mascotBody: "deer", color: "orange", avatarCrop: "mascot", mascotExpression: null, mascotFaceColor: null });
    expect(Object.hasOwn(patch, "mascotBody")).toBe(true);
  });

  it("applies the same reset to a personal Team Cloud MengBot", () => {
    expect(resetMascotPatch({ defaultBot: { person: "ada@example.test" } })).toBe(RESET_DEFAULT_BOT_MASCOT_PATCH);
  });

  it("keeps the existing green cursor reset for every ordinary bot", () => {
    const patch = resetMascotPatch({});
    expect(patch).toBe(RESET_MASCOT_PATCH);
    expect(patch).toEqual({ avatarCrop: "mascot", color: "green", mascotExpression: null, mascotBody: "cursor", mascotFaceColor: null });
    expect(resetMascotPatch({ defaultBot: undefined })).toBe(RESET_MASCOT_PATCH);
  });
});

describe("picking colours and bodies for the built-in helper's deer", () => {
  const legacy = { defaultBot: {}, color: "chrome" as const, mascotBody: null };

  it("recolours the official deer directly for ordinary colour picks, without swapping its body", () => {
    for (const color of ["blue", "pink", "green", "orange"] as const) {
      expect(mascotColorPatch(legacy, color)).toEqual({ color });
    }
    expect(mascotColorPatch({ defaultBot: {}, color: "orange" as const, mascotBody: "deer" as const }, "pink")).toEqual({ color: "pink" });
  });

  it("records chrome as an explicit choice so an old helper turned chrome stays chrome instead of reading as the orange legacy default", () => {
    expect(mascotColorPatch(legacy, "chrome")).toEqual({ color: "chrome", mascotBody: "deer" });
    expect(mascotColorPatch({ defaultBot: { person: "ada@example.test" }, color: "orange" as const, mascotBody: null }, "chrome")).toEqual({ color: "chrome", mascotBody: "deer" });
    expect(mascotColorPatch({ defaultBot: {}, color: "orange" as const, mascotBody: "deer" as const }, "chrome")).toEqual({ color: "chrome" });
    expect(mascotColorPatch({ defaultBot: {}, color: "orange" as const, mascotBody: "star" as const }, "chrome")).toEqual({ color: "chrome" });
  });

  it("materialises orange when an old chrome helper picks another body, so the shape it gets is the orange it was shown", () => {
    expect(mascotBodyPatch(legacy, "star")).toEqual({ mascotBody: "star", color: "orange" });
    expect(mascotBodyPatch(legacy, "deer")).toEqual({ mascotBody: "deer", color: "orange" });
    expect(mascotBodyPatch({ defaultBot: {}, color: "blue" as const, mascotBody: null }, "star")).toEqual({ mascotBody: "star" });
    expect(mascotBodyPatch({ defaultBot: {}, color: "orange" as const, mascotBody: "star" as const }, "deer")).toEqual({ mascotBody: "deer" });
  });

  it("leaves ordinary bots exactly as before: a colour only changes the colour and a body only changes the body", () => {
    const ordinary = { color: "green" as const, mascotBody: null };
    expect(mascotColorPatch(ordinary, "blue")).toEqual({ color: "blue" });
    expect(mascotColorPatch(ordinary, "chrome")).toEqual({ color: "chrome" });
    expect(mascotBodyPatch(ordinary, "star")).toEqual({ mascotBody: "star" });
    expect(mascotBodyPatch({ color: "chrome" as const, mascotBody: "cursor" as const }, "deer")).toEqual({ mascotBody: "deer" });
  });
});
