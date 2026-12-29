// @vitest-environment happy-dom
// The work mode cards in a real DOM: choosing a mode is a direct PATCH, and a mode the server refuses never looks selected.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BotEditorContext } from "./BotEditorContext";
import type { LocaleKey } from "@/locales";

// React's act() needs the host to say it is a test environment before any render is scheduled.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({ dispatched: [] as unknown[] }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: {}, dispatch: (action: unknown) => fixture.dispatched.push(action) }) };
});

const { WorkModeSection } = await import("./WorkModeSection");

const base: Bot = {
  id: "pepper", name: "Pepper", threadId: "current", title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "claude", model: "fixture" },
};

type Request = (path: string, init?: RequestInit) => Promise<unknown>;
let host: HTMLDivElement;
let root: Root;

const settle = async () => {
  for (let index = 0; index < 4; index += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};
const render = async (bot: Bot, request: Request) => {
  await act(async () => {
    root.render(createElement(BotEditorContext.Provider, { value: { request: request as never } }, createElement(WorkModeSection, { bot })));
  });
};
const inputs = () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const checked = () => inputs().filter((input) => input.checked).map((input) => input.value);
const pick = async (mode: string) => {
  const input = inputs().find((candidate) => candidate.value === mode);
  expect(input, mode).toBeTruthy();
  await act(async () => {
    input!.click();
  });
  await settle();
};
const option = (mode: string) => host.querySelector<HTMLElement>(`[data-work-mode="${mode}"]`)!;

beforeEach(() => {
  setLocale("en");
  fixture.dispatched = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
});

describe("a bot's work mode", () => {
  it("offers the three modes with a title and a one-line meaning, and highlights the saved one", async () => {
    await render(base, vi.fn());
    expect(inputs().map((input) => input.value)).toEqual(["standard", "chat", "minimal"]);
    expect(checked()).toEqual(["standard"]);
    for (const mode of ["standard", "chat", "minimal"] as const) {
      expect(option(mode).textContent).toContain(t(`botSettings.workMode.${mode}.title` as LocaleKey));
      expect(option(mode).textContent).toContain(t(`botSettings.workMode.${mode}.description` as LocaleKey));
    }
    expect(host.querySelector('[role="radiogroup"]')!.getAttribute("aria-label")).toBe(t("botSettings.workMode.title"));

    await render({ ...base, workMode: "chat" }, vi.fn());
    expect(checked()).toEqual(["chat"]);
    await render({ ...base, workMode: "minimal" }, vi.fn());
    expect(checked()).toEqual(["minimal"]);
    // A stored value nobody recognises reads as the default mode.
    await render({ ...base, workMode: "bogus" as never }, vi.fn());
    expect(checked()).toEqual(["standard"]);
  });

  it("saves the picked mode with a direct PATCH and takes the server's answer", async () => {
    const saved = { ...base, workMode: "chat" as const };
    const request = vi.fn(async () => ({ bot: saved }));
    await render(base, request);
    await pick("chat");
    expect(request).toHaveBeenCalledExactlyOnceWith(`/api/bots/${base.id}`, {
      method: "PATCH",
      body: JSON.stringify({ workMode: "chat" }),
    });
    expect(fixture.dispatched).toEqual([{ type: "botPatched", bot: saved }]);
  });

  it("keeps the saved mode selected and shows the server's own words when the mode is refused", async () => {
    const refusal = "This engine does not support the chat work mode";
    const request = vi.fn(async () => {
      throw new Error(refusal);
    });
    await render({ ...base, workMode: "standard" }, request);
    await pick("chat");
    expect(request).toHaveBeenCalledTimes(1);
    expect(checked()).toEqual(["standard"]);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(refusal);
    expect(fixture.dispatched).toEqual([]);
  });

  it("asks nothing when the saved mode is picked again", async () => {
    const request = vi.fn();
    await render({ ...base, workMode: "minimal" }, request);
    await pick("minimal");
    expect(request).not.toHaveBeenCalled();
  });

  it("accepts an acknowledged choice when the answer carries no bot", async () => {
    const request = vi.fn(async () => ({}));
    await render(base, request);
    await pick("minimal");
    expect(fixture.dispatched).toEqual([{ type: "botPatched", bot: { ...base, workMode: "minimal" } }]);
  });
});
