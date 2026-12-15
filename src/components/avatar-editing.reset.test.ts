import { describe, expect, it } from "vitest";

import { RESET_DEFAULT_BOT_MASCOT_PATCH, RESET_MASCOT_PATCH, resetMascotPatch } from "./avatar-editing";

describe("resetMascotPatch", () => {
  it("returns the built-in MengBot to the official chrome deer mark, clearing every custom mascot choice", () => {
    const patch = resetMascotPatch({ defaultBot: {} });
    expect(patch).toEqual({ avatarCrop: "mascot", color: "chrome", mascotExpression: null, mascotBody: null, mascotFaceColor: null });
    expect(patch).toBe(RESET_DEFAULT_BOT_MASCOT_PATCH);
    // The server stores a cleared body as null; JSON must carry the key instead of dropping undefined.
    expect(JSON.parse(JSON.stringify(patch))).toMatchObject({ mascotBody: null, color: "chrome", avatarCrop: "mascot" });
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
