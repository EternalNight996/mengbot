// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type PhoneBarItem = { key: string; label?: string; active?: boolean; onSelect: () => void };

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: { activeView: "chat", activeWorkspaceId: "mengbot", workbenchFocus: { view: "gallery" }, bots: [], groups: [] } as {
    activeView: string; activeWorkspaceId?: string; workbenchFocus?: { view: string }; bots: unknown[]; groups: unknown[];
  },
  items: [] as PhoneBarItem[],
  html: "",
  members: [] as readonly string[],
}));
vi.mock("@/lib/workspace-preferences", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/workspace-preferences")>(),
  useWorkspaceMembers: () => fixture.members,
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/market-hub", () => ({ openMarketHub: vi.fn() }));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => [] }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => false }));
vi.mock("./SidebarFooterNav", () => ({ useAutomationsNeedYou: () => false }));
vi.mock("./CloudRoomCard", () => ({ CloudRoomCard: () => null }));
vi.mock("./CloudUsageMeter", () => ({ CloudUsageCard: () => null }));
vi.mock("./UpdateIndicator", () => ({ UpdateIndicator: () => null }));
vi.mock("@/mobile/MobileTabBar", () => ({ MobileTabBar: () => null }));
vi.mock("./SidebarPopoverMenu", () => ({
  SidebarPopoverMenu: (props: { items: PhoneBarItem[] }) => {
    fixture.items = props.items;
    return null;
  },
}));

import { SidebarPhoneBar } from "./SidebarPhoneBar";

function phoneTools(activeView = "chat", activeWorkspaceId = "mengbot") {
  fixture.state = { activeView, activeWorkspaceId, workbenchFocus: { view: "gallery" }, bots: [], groups: [] };
  fixture.html = renderToStaticMarkup(createElement(SidebarPhoneBar, { query: "", onQuery: () => {} }));
  return fixture.items;
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.items = [];
  fixture.html = "";
  fixture.members = [];
});

describe("the phone's workspace menu", () => {
  it("derives no tool entries for the default workspace on chat, routines or the hub gallery, never the old toolbar or base rows", () => {
    expect(phoneTools()).toEqual([]);
    expect(phoneTools("routines")).toEqual([]);
    expect(phoneTools("workbench")).toEqual([]);
    // The bar itself stays: workspace switch row, tools trigger and search remain, only the menu's tool rows are empty.
    expect(fixture.html).toContain("data-sidebar-phone-workspace");
    expect(fixture.html).toContain('data-workspace-switcher="full"');
    expect(fixture.html).toContain('data-workspace-mark="mengbot"');
    expect(fixture.html).toContain('src="/app-icon.svg"');
    expect(fixture.html).toContain('placeholder="Search"');
    for (const old of ["mengbot", "automations", "workspace-hub", "mall", "ai-voice", "web-panel-mall", "canvas-workflow", "team-map", "files", "apps", "market"]) {
      expect(fixture.items.map((item) => item.key)).not.toContain(old);
    }
  });

  it("lists Automations only as the joined built-in tool's own row, selected with selectWorkspace and current in its tool workspace", () => {
    fixture.members = ["tool:automations"];
    // Viewing routines in the default workspace still draws no row.
    expect(phoneTools("routines")).toEqual([]);
    const row = phoneTools("routines", "tool:automations").find((item) => item.key === "tool:automations")!;
    expect(row).toBeTruthy();
    expect(row.label).toBe("Automations");
    expect(row.active).toBe(true);
    row.onSelect();
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "selectWorkspace", id: "tool:automations" });
  });

  it("lists no workspace hub or MengBot rows on the hub gallery or the default workspace; those are reached from the switcher, not the tools menu", () => {
    expect(phoneTools("workbench")).toEqual([]);
    expect(phoneTools("chat", "mengbot")).toEqual([]);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });
});