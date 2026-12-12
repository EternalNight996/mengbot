// @vitest-environment happy-dom
// A .test.ts, with createElement instead of JSX: vite.config.ts collects only src/**/*.test.ts, so a .tsx test never runs.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { GEAR_IDS } from "../../../shared/gear";
import { GearField } from "./GearField";

const base: Bot = {
  id: "pepper", name: "Pepper", threadId: "current", title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "claude", model: "fixture" }, approvalMode: "ask",
  tasks: [{ threadId: "current", title: "Current thread", createdAt: 1, approvalMode: "ask" }],
};
const DETAIL = {
  none: t("botSettings.gear.detail.none"),
  redteam: t("botSettings.gear.detail.redteam"),
  recon: t("botSettings.gear.detail.recon"),
  lateral: t("botSettings.gear.detail.lateral"),
  radio: t("botSettings.gear.detail.radio"),
  re: t("botSettings.gear.detail.re"),
  custom: t("botSettings.gear.detail.custom"),
} as const;

let host: HTMLDivElement;
let root: Root;

function render(bot: Bot, patch = vi.fn()) {
  flushSync(() => root.render(createElement(GearField, { bot, patch })));
  return { patch, field: host.querySelector<HTMLDivElement>("[data-gear-field]")! };
}
const selectOf = (field: HTMLElement) => field.querySelector<HTMLSelectElement>("select")!;
const optionsOf = (field: HTMLElement) => [...selectOf(field).querySelectorAll<HTMLOptionElement>("option")];
function choose(field: HTMLElement, value: string) {
  const select = selectOf(field);
  flushSync(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("a bot's gear", () => {
  it("offers no gear and the six gears, in one list labelled for the control", () => {
    const { field } = render(base);
    expect(optionsOf(field).map((option) => option.value)).toEqual(["", ...GEAR_IDS]);
    expect(optionsOf(field).map((option) => option.textContent)).toEqual([
      t("botSettings.gear.none"),
      t("botSettings.gear.option.redteam"), t("botSettings.gear.option.recon"), t("botSettings.gear.option.lateral"),
      t("botSettings.gear.option.radio"), t("botSettings.gear.option.re"), t("botSettings.gear.option.custom"),
    ]);
    expect(field.querySelector("label")!.htmlFor).toBe(selectOf(field).id);
    expect(field.textContent).toContain(t("botSettings.gear.title"));
  });

  it("gives every option its one-line reason on hover", () => {
    const { field } = render(base);
    expect(optionsOf(field).map((option) => option.title)).toEqual([
      DETAIL.none, DETAIL.redteam, DETAIL.recon, DETAIL.lateral, DETAIL.radio, DETAIL.re, DETAIL.custom,
    ]);
    expect(DETAIL.recon.trim()).not.toBe("");
  });

  it("shows the gear a bot already has, and no gear for a bot without one", () => {
    expect(selectOf(render({ ...base, gear: "recon" }).field).value).toBe("recon");
    expect(selectOf(render(base).field).value).toBe("");
  });

  it("saves the choice the moment it is picked, and saves no gear as an empty string", () => {
    const { patch, field } = render(base);
    choose(field, "lateral");
    expect(patch).toHaveBeenCalledExactlyOnceWith({ gear: "lateral" });
    patch.mockClear();
    choose(field, "");
    expect(patch).toHaveBeenCalledExactlyOnceWith({ gear: "" });
  });

  it("says what the choice decides", () => {
    expect(render(base).field.textContent).toContain(t("botSettings.gear.help"));
  });
});
