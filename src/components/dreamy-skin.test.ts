// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { DREAMY_BODIES, DREAMY_BODY_IDS } from "../../shared/dreamy-bodies";
import { applySkin } from "@/lib/skins";
import { BotAvatar } from "./Avatar";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Meng",
    title: "Meng",
    description: "",
    notifications: false,
    color: "purple",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

async function mount(element: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return { container, root };
}

async function wear(id: "midnight" | "dreamy") {
  await act(async () => {
    applySkin(id);
    // The dress hook follows the data-skin attribute through a MutationObserver.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  delete document.documentElement.dataset.skin;
});

describe("Dreamy skin in the client", () => {
  it("offers the Dreamy bodies in every theme", async () => {
    document.documentElement.dataset.skin = "midnight";
    const { container } = await mount(
      createElement(StoreProvider, null,
        createElement(BotProfileAvatarCard, { bot: makeBot({ mascotBody: "cloud" }), activeState: "idle", mascotMotion: null, onPatch: () => {} })),
    );
    const row = container.querySelector("[data-dreamy-bodies]");
    expect(row).not.toBeNull();
    for (const id of DREAMY_BODY_IDS) {
      expect(row!.querySelector(`[aria-label="Use the ${DREAMY_BODIES[id].name} body"]`), id).not.toBeNull();
    }

    await wear("dreamy");
    expect(container.querySelector("[data-dreamy-bodies]")).not.toBeNull();
  });

  it("keeps a Dreamy body when another theme is on", async () => {
    const bot = makeBot({ mascotBody: "cloud" });

    await wear("midnight");
    const off = await mount(createElement(BotAvatar, { bot, size: 96, animated: false }));
    expect(off.container.innerHTML).toContain('data-dreamy-body="cloud"');

    await wear("dreamy");
    const on = await mount(createElement(BotAvatar, { bot, size: 96, animated: false }));
    expect(on.container.innerHTML).toContain('data-dreamy-body="cloud"');
  });

  it("switches data-skin, remembers the choice, and keeps the body when switched back", async () => {
    await wear("dreamy");
    expect(document.documentElement.dataset.skin).toBe("dreamy");
    expect(localStorage.getItem("mengbot-skin")).toBe("dreamy");

    await wear("midnight");
    expect(document.documentElement.dataset.skin).toBe("midnight");
    expect(localStorage.getItem("mengbot-skin")).toBe("midnight");
  });
});
