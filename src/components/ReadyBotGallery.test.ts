// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const opened = vi.hoisted(() => ({ props: null as null | { readyBotId?: string; onClose?: () => void; onCreated?: (bot: { id: string }) => void }, dispatch: vi.fn(), state: { config: null, bots: [] } as { config: { botLimit?: number } | null; bots: object[] } }));
const teamAdd = vi.hoisted(() => ({ add: vi.fn() }));
const hub = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("./lazy-screens", () => ({
  NewBotDialog: (props: NonNullable<typeof opened.props>) => { opened.props = props; return null; },
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ dispatch: opened.dispatch, state: opened.state }) }));
vi.mock("@/lib/template-add", () => ({ addTemplate: teamAdd.add }));
vi.mock("@/lib/market-hub", () => ({ openMarketHub: hub.open }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ReadyBotGallery } = await import("./ReadyBotGallery");
const { EMPLOYEE_TEMPLATES, READY_BOTS } = await import("@/lib/ready-bots");
const { TEAM_TEMPLATES } = await import("@/lib/team-templates");
const { setLocale } = await import("@/lib/i18n");

let root: Root;
let host: HTMLElement;
const onDialog = vi.fn();
const onAdded = vi.fn();

function render(search = "") {
  flushSync(() => root.render(createElement(ReadyBotGallery, { search, onDialog, onAdded })));
}
const cards = () => [...host.querySelectorAll("[data-ready-bot]")].map((card) => card.getAttribute("data-ready-bot"));
const button = (name: string) => [...host.querySelectorAll("button")].find((candidate) =>
  candidate.textContent === name || candidate.getAttribute("aria-label") === name)!;

const tab = (kind: string) => host.querySelector<HTMLButtonElement>(`[data-template-kind="${kind}"]`)!;
const teamCards = () => [...host.querySelectorAll("[data-team-template]")].map((card) => card.getAttribute("data-team-template"));

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  opened.props = null;
  opened.state = { config: null, bots: [] };
  opened.dispatch.mockReset();
  teamAdd.add.mockReset();
  teamAdd.add.mockResolvedValue({ bots: [{ id: "team-bot-1" }, { id: "team-bot-2" }], first: { id: "team-bot-1" } });
  hub.open.mockReset();
  onDialog.mockClear();
  onAdded.mockClear();
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("ready-made bots gallery", () => {
  it("shows every ready-made bot with its own Add button", () => {
    render();
    expect(cards()).toEqual(READY_BOTS.map((bot) => bot.id));
    const labels = [...host.querySelectorAll("button[aria-label^='Add ']")].map((add) => add.getAttribute("aria-label"));
    expect(new Set(labels).size).toBe(READY_BOTS.length);
    expect(host.textContent).toContain("Try: “Add my monstera: living room, bright indirect light”");
    expect(host.textContent).toContain("Includes a paused routine");
  });

  it("narrows to a category and back to all", () => {
    render();
    flushSync(() => button("Design").click());
    expect(cards()).toEqual(["design-critic"]);
    expect(button("Design").getAttribute("aria-pressed")).toBe("true");
    flushSync(() => button("All").click());
    expect(cards()).toHaveLength(READY_BOTS.length);
  });

  it("follows the Templates search and hides itself when nothing matches", () => {
    render("plant");
    expect(cards()).toEqual(["plant-care"]);
    render("no bot is called this");
    expect(host.querySelector("section")).toBeNull();
  });

  it("opens New bot filled in with the chosen bot, and tells Templates to step aside", () => {
    render();
    flushSync(() => button("Add Fern, Plant care log").click());
    expect(opened.props?.readyBotId).toBe("plant-care");
    expect(onDialog).toHaveBeenLastCalledWith(true);
    opened.props!.onCreated!({ id: "new-bot" });
    expect(onAdded).toHaveBeenCalledWith({ id: "new-bot" });
    expect(onDialog).toHaveBeenLastCalledWith(false);
  });

  it("on a paired device, which cannot read the host's defaults, makes the bot at once", () => {
    vi.stubGlobal("ogb", { remoteClient: { active: true } });
    render();
    flushSync(() => button("Add Fern, Plant care log").click());
    expect(opened.props).toBeNull();
    expect(opened.dispatch).toHaveBeenCalledWith({ type: "newBot", onCreated: onAdded });
  });

  it("gives Templates its keys back when New bot is closed without creating", () => {
    render();
    flushSync(() => button("Add Echo, Humanizer").click());
    flushSync(() => opened.props!.onClose!());
    expect(onDialog).toHaveBeenLastCalledWith(false);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("at Starter's limit opens the upgrade popup instead of a form to fill in", async () => {
    const { botLimitShown, closeBotLimit } = await import("@/lib/bot-limit");
    opened.state = { config: { botLimit: 5 }, bots: Array.from({ length: 5 }, () => ({})) };
    render();
    flushSync(() => button("Add Fern, Plant care log").click());
    expect(opened.props).toBeNull();
    expect(onDialog).not.toHaveBeenCalled();
    expect(botLimitShown()).toBe(true);
    closeBotLimit();
  });
});

describe("the three kinds of template", () => {
  it("offers Teams, Workflows and Digital employees, and starts on the teams built into the app", () => {
    render();
    expect([...host.querySelectorAll("[data-template-kind]")].map((button) => button.getAttribute("data-template-kind")))
      .toEqual(["teams", "workflows", "employee"]);
    expect(tab("teams").getAttribute("aria-selected")).toBe("true");
    expect(cards()).toEqual(READY_BOTS.map((bot) => bot.id));
  });

  it("keeps the categories on the built-in bots only", () => {
    render();
    flushSync(() => tab("employee").click());
    expect(host.querySelector("[data-ready-bot]")).toBeNull();
    expect(button("Design")).toBeUndefined();
    flushSync(() => tab("teams").click());
    expect(button("Design")).toBeDefined();
  });

  it("shows digital employees with a job and adds one through the same review dialog", () => {
    render();
    flushSync(() => tab("employee").click());
    expect([...host.querySelectorAll("[data-employee-template]")].map((card) => card.getAttribute("data-employee-template")))
      .toEqual(EMPLOYEE_TEMPLATES.map((bot) => bot.id));
    flushSync(() => button("Add Nova, Customer support specialist").click());
    expect(opened.props?.readyBotId).toBe("employee-support");
    expect(onDialog).toHaveBeenLastCalledWith(true);
  });

  it("adds a ready-made workflow team as new bots through the team importer and says what landed", async () => {
    render();
    flushSync(() => tab("workflows").click());
    expect(teamCards()).toEqual(TEAM_TEMPLATES.map((template) => template.id));
    const first = host.querySelector<HTMLElement>(`[data-team-template="${TEAM_TEMPLATES[0]!.id}"] button`)!;
    await act(async () => first.click());
    expect(teamAdd.add).toHaveBeenCalledTimes(1);
    const [manifest, dispatch, options] = teamAdd.add.mock.calls[0]!;
    expect(manifest).toMatchObject({ format: "mengbot.team", version: 2 });
    expect(manifest.team.members).toHaveLength(TEAM_TEMPLATES[0]!.members.length);
    expect(manifest.team.members[0]).toMatchObject({
      key: TEAM_TEMPLATES[0]!.members[0]!.key,
      name: TEAM_TEMPLATES[0]!.members[0]!.name,
      appearance: { color: TEAM_TEMPLATES[0]!.members[0]!.color, mascotBody: TEAM_TEMPLATES[0]!.members[0]!.mascotBody },
    });
    expect(dispatch).toBe(opened.dispatch);
    expect(options).toBeUndefined();
    expect(onAdded).toHaveBeenCalledWith({ id: "team-bot-1" });
    expect(host.textContent).toContain("Added Content Growth Team (2 bots).");
    expect(teamCards()).toHaveLength(TEAM_TEMPLATES.length);
  });

  it("keeps a failed team import visible with the reason instead of pretending it worked", async () => {
    teamAdd.add.mockRejectedValue(new Error("The server refused this team."));
    render();
    flushSync(() => tab("workflows").click());
    const first = host.querySelector<HTMLElement>(`[data-team-template="${TEAM_TEMPLATES[0]!.id}"] button`)!;
    await act(async () => first.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The server refused this team.");
    expect(onAdded).not.toHaveBeenCalled();
    expect(first.hasAttribute("disabled")).toBe(false);
  });

  it("searches all three kinds, and hides itself only when none of them match", () => {
    render("plant");
    expect(cards()).toEqual(["plant-care"]);
    render("customer");
    // Nothing built-in matches the ready-made bots, but the other kinds do, so the panel stays.
    expect(cards()).toEqual([]);
    flushSync(() => tab("employee").click());
    expect([...host.querySelectorAll("[data-employee-template]")].map((card) => card.getAttribute("data-employee-template")))
      .toEqual(["employee-support"]);
    flushSync(() => tab("workflows").click());
    expect(teamCards()).toEqual(["customer-success"]);
    render("no template is called this");
    expect(host.querySelector("section")).toBeNull();
  });

  it("names the employees and the new sections in Chinese when the app is in Chinese", () => {
    setLocale("zh");
    render();
    expect(tab("teams").textContent).toBe("团队模版");
    expect(tab("workflows").textContent).toBe("工作流模版");
    flushSync(() => tab("employee").click());
    expect(host.textContent).toContain("小服");
    expect(host.textContent).toContain("客服专员");
  });

  it("points at the app market for the live lists instead of keeping a second one", () => {
    render();
    expect(host.textContent).toContain("Open in the marketplace");
    flushSync(() => button("Open in the marketplace").click());
    expect(hub.open).toHaveBeenCalledWith("templates");
  });
});
