// @vitest-environment happy-dom
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ values: [] as unknown[], index: 0, admin: true as boolean | null, openHub: vi.fn() }));
vi.mock("@/lib/market-hub", () => ({
  openMarketHub: fixture.openHub,
  closeMarketHub: () => {},
  selectMarketHubTab: () => {},
  useMarketHub: () => ({ open: false, tab: "skills" }),
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    return [fixture.values[index], (next: unknown) => {
      fixture.values[index] = typeof next === "function" ? (next as (value: unknown) => unknown)(fixture.values[index]) : next;
    }];
  },
  useRef: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = { current: initial };
    return fixture.values[index];
  },
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useEffect: () => {},
  useLayoutEffect: () => {},
}));
vi.mock("react-dom", () => ({ createPortal: (node: ReactNode) => node }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("./MenuMotion", () => ({
  useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }),
  useHeldMenuMotion: (value: unknown) => ({ shown: value !== null, value, closing: false, className: "", exitProps: {} }),
}));
vi.mock("./DesktopCapabilities", async () => {
  const { initialDesktopCapabilities } = await import("@/lib/desktop");
  return { useDesktopCapabilities: () => ({ capabilities: initialDesktopCapabilities() }), windowFramed: () => false };
});
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => true }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => false, setAdvancedMode: () => {} }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: vi.fn() }) };
});

import { Sidebar } from "./Sidebar";

type Props = { children?: ReactNode; onClick?: () => void; role?: string; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...nodes(child.props.children)];
  });
}
function words(value: ReactNode): string {
  return Children.toArray(value).map((child) => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    return isValidElement<Props>(child) ? words(child.props.children) : "";
  }).join("");
}
function render() {
  fixture.index = 0;
  return nodes(Sidebar({ open: true, onClose: () => {} }));
}
function plusMenu(admin: boolean | null) {
  fixture.values = [];
  fixture.admin = admin;
  const trigger = render().find((node) => node.type === "button" && String(node.props["aria-label"]).startsWith("New"))!;
  // Sidebar is called as a function here, so React never attaches its button ref; supply the measured rect togglePlus needs.
  const attachRef = trigger.props.ref as ((node: unknown) => void) | undefined;
  attachRef?.({
    getBoundingClientRect: () => ({ top: 8, bottom: 40, left: 12, right: 44, width: 32, height: 32 }),
    contains: () => false,
  });
  trigger.props.onClick!();
  return render().filter((node) => node.props.role === "menuitem").map((node) => words(node.props.children));
}

describe("the sidebar's + menu", () => {
  it("offers a new bot and the tools to someone who can make one, and while that isn't known yet", () => {
    // 工具入口（开箱商城 / 自动化 / 画布工作流 / 指挥中心）对所有人生效：Simple 模式会把工具列藏起来，这里是唯一入口。
    for (const admin of [true, null]) {
      expect(plusMenu(admin)).toEqual([
        "New bot", "New group chat", "开箱商城", "Automations", "Canvas workflows", "Command center",
      ]);
    }
  });

  it("offers no new bot or team to a User, but keeps the tools reachable", () => {
    expect(plusMenu(false)).toEqual(["New group chat", "开箱商城", "Automations", "Canvas workflows", "Command center"]);
  });
});
