import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { SKINS, SKIN_IDS, PICKER_SKIN_IDS, PICKER_SKINS, DEFAULT_SKIN_CHOICE, PRIOR_INSTALL_SKIN, THEME_SKINS, resolveSkin } from "./skins";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../styles.css"),
  "utf8",
);

const blocks = new Set(
  [...css.matchAll(/\[data-skin="([a-z-]+)"\]/g)].map(([, id]) => id),
);

describe("skins", () => {
  it("gives every registered skin a stylesheet block", () => {
    for (const id of SKIN_IDS) expect(blocks).toContain(id);
  });

  it("registers every stylesheet block", () => {
    for (const id of blocks) expect(SKIN_IDS).toContain(id as (typeof SKIN_IDS)[number]);
  });

  it("defines the same tokens in every skin", () => {
    const tokensOf = (id: string) => {
      const body = css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      return new Set([...body.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
    };
    const reference = tokensOf(PRIOR_INSTALL_SKIN);
    expect(reference.size).toBeGreaterThan(15);
    expect(reference).toContain("--color-composer-ring");
    for (const id of SKIN_IDS) {
      expect([...reference].filter((t) => !tokensOf(id).has(t))).toEqual([]);
    }
  });

  it("tints a hovered menu row with ink at 6% in Midnight and Daylight, and with raised at 70% in every other skin", () => {
    for (const id of SKIN_IDS) {
      const body = css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      const token = (name: string) => body.match(new RegExp(`(?:^|\\s)${name}:\\s*([^;]+);`))?.[1]?.trim();
      const expected = id === "midnight" || id === "daylight"
        ? `${token("--color-ink")}0f`
        : "color-mix(in srgb, var(--color-raised) 70%, transparent)";
      expect(token("--color-menu-hover"), id).toBe(expected);
    }
  });

  it("selects a code-only light or dark palette in every nearest skin", () => {
    for (const id of SKIN_IDS) {
      const body = css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? "";
      const scheme = ["atelier", "lagoon", "linen", "daylight", "meadow", "pop", "ukiyoe"].includes(id) ? "light" : "dark";
      expect(body).toContain(`--code-color-scheme: ${scheme};`);
    }
    expect(css).toMatch(/\.chat-md \.shiki\s*\{\s*color-scheme:\s*var\(--code-color-scheme\);\s*\}/);
  });

  it("adds Meadow without moving or replacing the original eight", () => {
    expect(SKIN_IDS).toContain("meadow");
    expect(SKIN_IDS.slice(0, 8)).toEqual([
      "midnight", "atelier", "foundry", "lagoon", "graphite", "linen", "dusk", "daylight",
    ]);
    expect(PRIOR_INSTALL_SKIN).toBe("midnight");
  });

  it("offers only the remaining themes", () => {
    expect(PICKER_SKIN_IDS).toEqual([
      "dreamy", "halloween", "pop", "foundry", "meadow", "daylight", "dusk", "midnight",
    ]);
    expect(PICKER_SKINS.map((skin) => skin.id)).toEqual([...PICKER_SKIN_IDS]);
  });

  it("defaults to Midnight and still resolves the system choice", () => {
    expect(DEFAULT_SKIN_CHOICE).toBe("midnight");
    expect(THEME_SKINS).toEqual({ light: "daylight", dark: "midnight" });
    expect(resolveSkin("system", false)).toBe("daylight");
    expect(resolveSkin("system", true)).toBe("midnight");
    expect(resolveSkin("meadow", true)).toBe("meadow");
  });

  it("keeps Meadow's own bubble light, in the page's ink", () => {
    expect(css).not.toMatch(/@scope \(\[data-skin="meadow"\]\) to \(\[data-skin\]\)\s*\{\s*\.bg-bubble-user\s*\{/);
    expect(css).toMatch(/\[data-skin="meadow"\] \{[^}]*--color-bubble-user-ink: #0f1a13;/);
  });

  it("adds Pop after Meadow with its own inverted bubble and sticker scope", () => {
    expect(SKIN_IDS.slice(0, 9)).toEqual([
      "midnight", "atelier", "foundry", "lagoon", "graphite", "linen", "dusk", "daylight", "meadow",
    ]);
    expect(SKIN_IDS[9]).toBe("pop");
    expect(css).toMatch(/@scope \(\[data-skin="pop"\]\) to \(\[data-skin\]\)\s*\{\s*\.bg-bubble-user\s*\{/);
    expect(css).toMatch(/@scope \(\[data-skin="pop"\]:not\(\[data-skin-preview\]\)\) to \(\[data-skin\]\)/);
  });

  it("adds Halloween, dark, with its atmosphere kept off the picker miniature", () => {
    expect(SKIN_IDS).toContain("halloween");
    expect(SKINS.find((s) => s.id === "halloween")?.name).toBe("Halloween");
    expect(css).toMatch(/@scope \(\[data-skin="halloween"\]:not\(\[data-skin-preview\]\)\) to \(\[data-skin\]\)\s*\{\s*main\.bg-app\s*\{/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\[data-skin="halloween"\] main\.bg-app::before/);
  });

  it("appends the animal family after Ukiyo-e: six night scenes, each its own moon", () => {
    expect(SKIN_IDS.indexOf("ukiyoe")).toBe(13);
    expect(SKIN_IDS.slice(-6)).toEqual(["stag", "owl", "hummingbird", "otter", "fox", "rabbit"]);
    for (const id of SKIN_IDS.slice(-6)) {
      expect(css).toMatch(new RegExp(`@scope \\(\\[data-skin="${id}"\\]:not\\(\\[data-skin-preview\\]\\)\\) to \\(\\[data-skin\\]\\)\\s*\\{\\s*main\\.bg-app\\s*\\{`));
    }
    expect(css).toMatch(/\[data-skin="stag"\] \{[^}]*--color-accent: #E3B341;/);
  });

  it("adds Ukiyo-e before the animal family: a light, static print, its furniture kept off the picker miniature", () => {
    expect(SKIN_IDS.indexOf("ukiyoe")).toBe(13);
    expect(SKINS.find((s) => s.id === "ukiyoe")?.name).toBe("Ukiyo-e");
    expect(css).toMatch(/\[data-skin="ukiyoe"\] \{[^}]*--code-color-scheme: light;[^}]*--color-bubble-user-ink: #f7f0e1;/);
    expect(css).toMatch(/@scope \(\[data-skin="ukiyoe"\]\) to \(\[data-skin\]\)\s*\{\s*\.bg-bubble-user\s*\{/);
    expect(css).toMatch(/@scope \(\[data-skin="ukiyoe"\]:not\(\[data-skin-preview\]\)\) to \(\[data-skin\]\)\s*\{\s*main\.bg-app\s*\{/);
    expect(css).toMatch(/\[data-skin="ukiyoe"\]\[data-skin-preview\]\s*\{/);
    const print = css.match(/@scope \(\[data-skin="ukiyoe"\]:not\(\[data-skin-preview\]\)\) to \(\[data-skin\]\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(print).toContain("feTurbulence");
    expect(print).not.toContain("animation");
  });

  it("adds Dreamy before Ukiyo-e: dark, with its starlight kept off the picker miniature", () => {
    expect(SKIN_IDS).toContain("dreamy");
    expect(SKINS.find((s) => s.id === "dreamy")?.name).toBe("Dreamy");
    expect(SKIN_IDS.indexOf("dreamy")).toBeLessThan(SKIN_IDS.indexOf("ukiyoe"));
    expect(css).toMatch(/@scope \(\[data-skin="dreamy"\]:not\(\[data-skin-preview\]\)\) to \(\[data-skin\]\)\s*\{\s*main\.bg-app\s*\{/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\[data-skin="dreamy"\] main\.bg-app::before/);
    expect(css).toMatch(/\[data-skin="dreamy"\] \.dreamy-float\s*\{[^}]*animation:/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*\[data-skin="dreamy"\] \.dreamy-float\s*\{\s*animation: none;/);
  });

  it("describes each skin exactly once", () => {
    expect(SKINS.map((s) => s.id).sort()).toEqual([...SKIN_IDS].sort());
    for (const skin of SKINS) {
      expect(skin.name.length).toBeGreaterThan(0);
      expect(skin.tagline.length).toBeGreaterThan(0);
    }
  });
});
