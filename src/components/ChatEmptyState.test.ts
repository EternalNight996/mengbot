// The MengBot's own empty chat: the mascot's full figure in place of a bot avatar, wearing 专注 while the bot is at
// work and 开心 while it is not — and a bot of the person's own keeps its avatar exactly where it was.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { EmptyChat, mengBotFigureMood } from "./ChatEmptyState";

vi.mock("@/state/store", () => ({ api: vi.fn(), useStore: () => ({ dispatch: vi.fn(), state: {} }) }));

const bot = (patch: Partial<Bot> = {}): Bot => ({
  id: "meng",
  threadId: "t-meng",
  name: "MengBot",
  title: "Chief of Staff",
  description: "Your chief of staff",
  notifications: true,
  color: "chrome",
  unread: false,
  modelSelection: { instanceId: "claude", model: "m" },
  messages: [],
  defaultBot: {},
  ...patch,
} as unknown as Bot);

const render = (value: Bot = bot()) => renderToStaticMarkup(createElement(EmptyChat, { bot: value }));

describe("the MengBot's own empty chat", () => {
  it("shows the full figure at 120, smiling, instead of an avatar", () => {
    setLocale("en");
    const html = render();
    expect(html).toContain('data-mengbot-figure="120"');
    expect(html).toContain('data-mengbot-mood="happy"');
    // The name and the description stay under it, where they were.
    expect(html).toContain("MengBot");
    expect(html).toContain("Your chief of staff");
  });

  it("presses its brows while a turn of its own is running", () => {
    expect(render(bot({ busy: true }))).toContain('data-mengbot-mood="focus"');
    expect(render(bot({ activity: "working" }))).toContain('data-mengbot-mood="focus"');
    // A turn on another thread of the same bot counts too: the empty chat is drawn while this thread is idle.
    expect(render(bot({ tasks: [{ threadId: "t-other", busy: true } as never] }))).toContain('data-mengbot-mood="focus"');
  });

  it("smiles when nothing is running", () => {
    expect(render(bot({ activity: "idle" }))).toContain('data-mengbot-mood="happy"');
    // Waiting on the person is not work: that turn is paused on their answer.
    expect(render(bot({ activity: "waiting-on-you" }))).toContain('data-mengbot-mood="happy"');
    expect(render(bot({ busy: false, activity: "no-signal" }))).toContain('data-mengbot-mood="happy"');
  });

  it("leaves a bot of the person's own at its avatar", () => {
    const html = render(bot({ defaultBot: undefined, name: "Writer", description: "Drafts things" }));
    expect(html).not.toContain("data-mengbot-figure");
    expect(html).toContain("Writer");
    expect(html).toContain("Drafts things");
  });

  it("reads the mood from the bot's own fields", () => {
    expect(mengBotFigureMood({ busy: true })).toBe("focus");
    expect(mengBotFigureMood({ activity: "working" })).toBe("focus");
    expect(mengBotFigureMood({ tasks: [{ busy: true } as never] })).toBe("focus");
    expect(mengBotFigureMood({})).toBe("happy");
    expect(mengBotFigureMood({ activity: "waiting-on-you" })).toBe("happy");
  });
});
