import { Children, isValidElement, type EffectCallback, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ values: [] as unknown[], index: 0, effects: [] as EffectCallback[] }));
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
  useEffect: (effect: EffectCallback) => { fixture.effects.push(effect); },
  useLayoutEffect: () => {},
}));
vi.mock("react-dom", () => ({ createPortal: (node: ReactNode) => node }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("./MenuMotion", () => ({
  useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }),
  useHeldMenuMotion: (value: unknown) => ({ shown: value !== null, value, closing: false, className: "", exitProps: {} }),
}));
vi.mock("./DesktopCapabilities", async () => {
  const { initialDesktopCapabilities } = await import("@/lib/desktop");
  return { useDesktopCapabilities: () => ({ capabilities: initialDesktopCapabilities() }), windowFramed: () => false };
});
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => true }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => true, setAdvancedMode: () => {} }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: vi.fn() }) };
});

import { Sidebar } from "./Sidebar";
import { SidebarNewChatPanel } from "./SidebarNewChatPanel";

type Props = { children?: ReactNode; className?: string; onClick?: () => void; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...nodes(child.props.children)];
  });
}
function render() {
  fixture.index = 0;
  fixture.effects = [];
  return nodes(Sidebar({ open: false, onClose: () => {} }));
}
const trigger = (label: string) => render().find((node) => node.type === "button" && node.props["aria-label"] === label)!;

let window: EventTarget;
function runEffects() {
  // The sidebar's other effects reach for desktop bridges this test does not stub; only the listeners they bind matter
  // here.
  for (const effect of fixture.effects) {
    try { effect(); } catch {}
  }
}
function key(name: string, prevented = false) {
  const event = new Event("keydown", { cancelable: true });
  Object.assign(event, { key: name, isComposing: false });
  if (prevented) event.preventDefault();
  window.dispatchEvent(event);
  return event;
}
function press(target: unknown) {
  const event = new Event("pointerdown");
  Object.defineProperty(event, "target", { value: target });
  window.dispatchEvent(event);
}

const menus = [
  { name: "New or share", label: "New or share", item: "Create department" },
];
const text = (tree: ReactElement<Props>[]) => tree.map((node) => Children.toArray(node.props.children).filter((child) => typeof child === "string").join(" ")).join(" ");

beforeEach(() => {
  fixture.values = [];
  window = new EventTarget();
  vi.stubGlobal("window", Object.assign(window, { innerWidth: 1280, innerHeight: 800, ogb: undefined, setTimeout, clearTimeout }));
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  // The + menu portals into document.body; createPortal is replaced by an identity function in this test.
  vi.stubGlobal("document", { body: {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe.each(menus)("sidebar header menu: $name", ({ label, item }) => {
  const open = () => {
    const button = trigger(label);
    // Sidebar is called as a plain function here, so attach the measured rect togglePlus reads from its ref.
    (button.props.ref as ((node: unknown) => void) | undefined)?.({
      getBoundingClientRect: () => ({ top: 8, bottom: 40, left: 12, right: 44, width: 32, height: 32 }),
      contains: () => false,
    });
    button.props.onClick!();
    const tree = render();
    expect(text(tree)).toContain(item);
    return tree;
  };

  it("does not cover the window with a click-eating backdrop", () => {
    const tree = open();
    expect(tree.some((node) => /\bfixed\b/.test(node.props.className ?? "") && /\binset-0\b/.test(node.props.className ?? ""))).toBe(false);
  });

  it("closes on Escape and marks the Escape handled", () => {
    open();
    runEffects();
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(text(render())).not.toContain(item);
  });

  it("leaves an Escape that an editor already handled alone", () => {
    open();
    runEffects();
    key("Escape", true);
    expect(text(render())).toContain(item);
  });

  it("closes on a press outside it, and not on one inside it", () => {
    const tree = open();
    const INSIDE = { closest: () => null };
    // The portalled + menu holds the outside-press ref (plusMenuRef); the trigger's ref is a callback.
    const root = tree.find((node) => node.props.role === "menu" && typeof node.props.ref === "object" && node.props.ref !== null);
    expect(root).toBeDefined();
    expect(text(nodes(root!.props.children))).toContain(item);
    (root!.props.ref as { current: unknown }).current = { contains: (target: unknown) => target === INSIDE };
    runEffects();
    press(INSIDE);
    expect(text(render())).toContain(item);
    press({ closest: () => null });
    expect(text(render())).not.toContain(item);
  });
});

describe("sidebar header menu: New chat", () => {
  it("leads the + menu and opens the New chat panel in its place", () => {
    const button = trigger("New or share");
    (button.props.ref as ((node: unknown) => void) | undefined)?.({
      getBoundingClientRect: () => ({ top: 8, bottom: 40, left: 12, right: 44, width: 32, height: 32 }),
      contains: () => false,
    });
    button.props.onClick!();
    const first = render().find((node) => node.type === "button" && text([node]).includes("New chat"));
    expect(first).toBeDefined();
    expect(render().some((node) => node.type === SidebarNewChatPanel)).toBe(false);
    first!.props.onClick!();
    vi.stubGlobal("document", { body: {} });
    const tree = render();
    expect(tree.some((node) => node.type === SidebarNewChatPanel)).toBe(true);
    expect(text(tree)).not.toContain("Create department");
  });
});
