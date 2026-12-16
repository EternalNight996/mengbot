import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { t } from "@/lib/i18n";
import { StoreProvider, type Bot } from "@/state/store";
import { draftOf, MengBotWelcomeCard, mengBotWelcomeDue, welcomeName, welcomePatch } from "./MengBotWelcome";
import { DEFAULT_BOT_NAME } from "@/lib/default-bot";

const meng = { id: "meng", threadId: "t1", name: "MengBot", title: "", description: "", notifications: true, color: "chrome", mascotBody: null,
  avatarUrl: null, unread: false, modelSelection: { instanceId: "claude", model: "sonnet" }, createdAt: 1, defaultBot: {} } as unknown as Bot;

describe("MengBot's first-launch welcome", () => {
  it("shows once, after onboarding and its tour, and never again after either choice", () => {
    const due = (bot: Pick<Bot, "welcomed" | "hidden"> | undefined, more: Partial<Parameters<typeof mengBotWelcomeDue>[0]> = {}) =>
      mengBotWelcomeDue({ bot, onboardingDue: false, welcomeOpen: false, tourOpen: false, ...more });
    expect(due({})).toBe(true);
    expect(due({ welcomed: true })).toBe(false);
    expect(due({}, { onboardingDue: true })).toBe(false);
    expect(due({}, { welcomeOpen: true })).toBe(false);
    expect(due({}, { tourOpen: true })).toBe(false);
    expect(due(undefined)).toBe(false);
    expect(due({ hidden: true })).toBe(false);
  });

  it("Add saves the person's changes, pins MengBot and keeps it in the sidebar", () => {
    expect(welcomePatch(meng, { ...draftOf(meng), name: " Jarvis ", color: "blue", mascotBody: "blob" }, true))
      .toEqual({ name: "Jarvis", color: "blue", mascotBody: "blob", welcomed: true, sidebarHidden: false, pinned: true });
  });

  it("Add with the panel never opened keeps the orange owl defaults, even for an old chrome helper record", () => {
    expect(draftOf(meng)).toMatchObject({ color: "orange", mascotBody: "owl" });
    expect(welcomePatch(meng, draftOf(meng), true)).toEqual({ welcomed: true, sidebarHidden: false, pinned: true });
  });

  it("Not now turns Show MengBot in the sidebar off, keeping what was changed, and nothing unchanged is sent", () => {
    expect(welcomePatch(meng, draftOf(meng), false)).toEqual({ welcomed: true, sidebarHidden: true });
    // A custom body materialises the orange the person saw instead of leaving them with the stored chrome colour.
    expect(welcomePatch(meng, { ...draftOf(meng), mascotBody: "star" }, false)).toEqual({ mascotBody: "star", color: "orange", welcomed: true, sidebarHidden: true });
  });

  it("records chrome as an explicit chrome owl choice rather than letting it fall back to the legacy orange", () => {
    expect(welcomePatch(meng, { ...draftOf(meng), color: "chrome" }, true)).toEqual({ color: "chrome", mascotBody: "owl", welcomed: true, sidebarHidden: false, pinned: true });
    expect(welcomePatch({ ...meng, color: "orange", mascotBody: "owl" }, { ...draftOf({ ...meng, color: "orange", mascotBody: "owl" } as Bot), color: "chrome" }, true)).toEqual({ color: "chrome", welcomed: true, sidebarHidden: false, pinned: true });
  });

  it("recolours the owl alone when only another colour is picked", () => {
    expect(welcomePatch(meng, { ...draftOf(meng), color: "blue" }, true)).toEqual({ color: "blue", welcomed: true, sidebarHidden: false, pinned: true });
  });

  it("saves an empty name as MengBot and caps a long one at the bot-name limit", () => {
    const jarvis = { ...meng, name: "Jarvis" };
    expect(welcomePatch(jarvis, { ...draftOf(jarvis), name: "   " }, true).name).toBe(DEFAULT_BOT_NAME);
    expect(welcomeName("x".repeat(300))).toHaveLength(100);
    expect(welcomeName("  Ada ")).toBe("Ada");
  });

  it("saves an uploaded picture as the bot's own edit screen would, and a colour picked after it goes back to the shape", () => {
    const uploaded = { ...draftOf(meng), avatarUrl: "/api/attachments/abc.png", avatarCrop: "circle" as const };
    expect(welcomePatch(meng, uploaded, true)).toEqual({ avatarUrl: "/api/attachments/abc.png", avatarCrop: "circle", welcomed: true, sidebarHidden: false, pinned: true });
    expect(welcomePatch(meng, { ...uploaded, color: "blue", avatarCrop: "mascot" }, true))
      .toEqual({ avatarUrl: "/api/attachments/abc.png", color: "blue", welcomed: true, sidebarHidden: false, pinned: true });
    const pictured = { ...meng, avatarUrl: "/api/attachments/abc.png", avatarCrop: "circle" } as Bot;
    expect(welcomePatch(pictured, { ...draftOf(pictured), avatarUrl: null, avatarCrop: "mascot" }, true))
      .toEqual({ avatarUrl: null, avatarCrop: "mascot", welcomed: true, sidebarHidden: false, pinned: true });
  });

  it("opens on MengBot's picture alone: the customise panel stays closed until the picture is clicked", () => {
    const html = renderToStaticMarkup(createElement(StoreProvider, null, createElement(MengBotWelcomeCard, { bot: meng, onClose: () => {} })));
    expect(html).toContain(`aria-label="${t("mengbotWelcome.customize", { name: "MengBot" })}"`);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-mengbot-welcome-panel="closed"');
    expect(html).toMatch(/data-mengbot-welcome-panel="closed"[^>]*|inert=""[^>]*data-mengbot-welcome-panel="closed"/);
    expect(html).toContain(t("mengbotWelcome.title", { name: "MengBot" }));
    expect(html).toContain(t("mengbotWelcome.add", { name: "MengBot" }));
    // The welcome's big picture is already the 守夜 owl the helper wears, not the old chrome/peach portrait.
    expect(html).toContain('data-meng-mascot="owl"');
    expect(html.toUpperCase()).toContain("DATA-MENG-OWL-FACE=\"DISCS\"");
    expect(html).not.toContain("app-icon.svg");
    expect(html).not.toContain("data-meng-peach");
  });
});
