// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  api: vi.fn(),
  dispatch: vi.fn(),
  config: {} as Record<string, unknown>,
  listeners: new Set<() => void>(),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => { fx.listeners.add(listener); return () => { fx.listeners.delete(listener); }; };
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => {
      const config = useSyncExternalStore(subscribe, () => fx.config);
      return { state: { ...actual.initialState, config, instances: [] as never }, dispatch: fx.dispatch };
    },
  };
});

const { VendorBundleSettings } = await import("./VendorBundleSettings");

/** The shape /api/vendor-bundles answers with, trimmed to what this panel reads. */
const vendors = [
  {
    id: "mengbot",
    name: "MengBot Aggregate",
    keyUrl: "https://pay.mengbot.com.cn/subscribe",
    docsUrl: "https://mengbot.com.cn/docs/capabilities",
    capabilities: [
      { capability: "chat", status: "wired", baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" },
      { capability: "image", status: "wired", baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-image" },
      { capability: "realtime", status: "not-wired", reason: "Its WebSocket path is not live yet", baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "mengbot-realtime" },
    ],
  },
  {
    id: "ark",
    name: "Volcengine Ark",
    keyUrl: "https://console.volcengine.com/ark",
    docsUrl: "https://www.volcengine.com/docs/82379",
    capabilities: [
      { capability: "chat", status: "not-wired", reason: "Chat runs on engines", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "deepseek-v4-1-flash-261017" },
      { capability: "image", status: "wired", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seedream-5-0-pro-260628" },
    ],
  },
];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fx.api.mockReset();
  fx.dispatch.mockReset();
  fx.api.mockImplementation(async (path: string) => {
    if (path === "/api/vendor-bundles") return { vendors };
    if (path === "/api/vendor-bundles/plan") {
      return {
        patch: { openaiCompat: { url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } },
        slots: [{ slot: "openaiCompat", capability: "chat", vendor: "mengbot" }],
      };
    }
    if (path === "/api/config") return { ...fx.config };
    return undefined;
  });
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const mount = () => flushSync(() => root.render(createElement(VendorBundleSettings)));
const vendorSelect = () => host.querySelector<HTMLSelectElement>("[data-vendor-select]")!;
const capability = (name: string) => host.querySelector<HTMLElement>(`[data-vendor-capability="${name}"]`);
const override = (name: string) => host.querySelector<HTMLSelectElement>(`[data-vendor-override="${name}"]`);

describe("the one-vendor panel", () => {
  it("opens on our own gateway, and lists every capability it can fill", async () => {
    mount();
    await vi.waitFor(() => expect(vendorSelect().options.length).toBe(2));
    expect(vendorSelect().value).toBe("mengbot");
    expect(capability("chat")!.textContent).toContain("mengbot-deepseek-flash");
    // A capability this build cannot fill says why instead of showing a model id.
    expect(capability("realtime")!.textContent).toContain("WebSocket");
  });

  it("offers another vendor for a capability only when that vendor can actually fill it", async () => {
    mount();
    await vi.waitFor(() => expect(override("image")).not.toBeNull());
    // Pictures: both vendors can, so the list has our gateway plus Ark.
    expect([...override("image")!.options].map((option) => option.value)).toEqual(["", "ark"]);
    // Chat: only our gateway fills it, so there is nothing to switch to and no dropdown at all.
    expect(override("chat")).toBeNull();
  });

  it("sends the chosen override with the plan, and says where each capability came from", async () => {
    mount();
    await vi.waitFor(() => expect(override("image")).not.toBeNull());
    flushSync(() => {
      const element = override("image")!;
      element.value = "ark";
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-vendor-apply]")!.click());
    await vi.waitFor(() => expect(fx.api.mock.calls.some(([path]) => path === "/api/vendor-bundles/plan")).toBe(true));
    const plan = fx.api.mock.calls.find(([path]) => path === "/api/vendor-bundles/plan")!;
    expect(JSON.parse(plan[1].body)).toEqual({ vendor: "mengbot", overrides: { image: "ark" } });
    await vi.waitFor(() => expect(host.querySelector("[data-vendor-saved]")!.textContent).toContain("chat"));
  });

  it("offers the priced tiers, shows what each costs, and sends the chosen one", async () => {
    // The gateway started publishing two price points for pictures; the panel is where a person picks one.
    const priced = structuredClone(vendors);
    const imageRow = priced[0]!.capabilities.find((entry) => entry.capability === "image")! as Record<string, unknown>;
    imageRow.price = { unit: "image", points: 20, cny: 0.2 };
    imageRow.tiers = [
      { id: "economy", label: "Cheap & fast", model: "mengbot-image", points: 20, cny: 0.2 },
      { id: "quality", label: "Quality", model: "hy-image-v3.5-preview", points: 25, cny: 0.25 },
    ];
    fx.api.mockImplementation(async (path: string, init?: { body?: string }) => {
      if (path === "/api/vendor-bundles") return { vendors: priced };
      if (path === "/api/vendor-bundles/plan") {
        const asked = JSON.parse(init?.body ?? "{}");
        return {
          patch: { imageGen: { customModel: asked.tiers?.image === "quality" ? "hy-image-v3.5-preview" : "mengbot-image" } },
          slots: [{ slot: "customImageApiKey", capability: "image", vendor: "mengbot", tier: asked.tiers?.image }],
        };
      }
      if (path === "/api/config") return { ...fx.config };
      return undefined;
    });
    mount();
    const tier = () => host.querySelector<HTMLSelectElement>(`[data-vendor-tier="image"]`);
    await vi.waitFor(() => expect(tier()).not.toBeNull());
    // Both points are offered, and the one matching the row's model is pre-selected.
    expect([...tier()!.options].map((option) => option.value)).toEqual(["economy", "quality"]);
    expect(tier()!.value).toBe("economy");
    expect(host.querySelector(`[data-vendor-price="image"]`)!.textContent).toContain("20");

    flushSync(() => {
      const element = tier()!;
      element.value = "quality";
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-vendor-apply]")!.click());
    await vi.waitFor(() => expect(fx.api.mock.calls.some(([path]) => path === "/api/vendor-bundles/plan")).toBe(true));
    const plan = fx.api.mock.calls.find(([path]) => path === "/api/vendor-bundles/plan")!;
    expect(JSON.parse(plan[1].body)).toMatchObject({ vendor: "mengbot", tiers: { image: "quality" } });
    // The confirmation names the tier, so nobody has to guess which picture model got written.
    await vi.waitFor(() => expect(host.querySelector("[data-vendor-saved]")!.textContent).toContain("Quality"));
  });
});
