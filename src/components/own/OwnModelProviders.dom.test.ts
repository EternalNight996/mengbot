// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  instances: [] as InstanceInfo[],
  api: vi.fn(),
  dispatch: vi.fn(),
}));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({
      state: { ...actual.initialState, config: fx.config, instances: fx.instances, bots: [] },
      dispatch: fx.dispatch,
      refreshInstances: async () => {}, refreshModels: async () => {},
    }),
  };
});

const { OwnModelProviders } = await import("./OwnModelProviders");

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];

function render() {
  flushSync(() => root.render(createElement(OwnModelProviders)));
}

function claude(): InstanceInfo {
  return {
    instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude", access: "subscription",
    snapshot: { state: "available", authenticated: true, account: { email: "owner@example.test", organization: "Studio" } },
    models: { default: "sonnet", options: [] },
    authentication: { method: "paste-code", signOut: true },
    claudeAccount: { configDir: "/profiles/claude", signInCommand: "claude auth login", signInShell: "sh", isDefault: true },
  } as unknown as InstanceInfo;
}

function addedEndpoint(instanceId: string, displayName: string, url: string): InstanceInfo {
  return {
    instanceId, driverKind: "openai-compat", displayName, access: "api", enabled: true, url,
    snapshot: { state: "available", authenticated: true },
    models: { default: "", options: [] },
  } as unknown as InstanceInfo;
}

beforeEach(() => {
  setLocale("en");
  // Mimic the desktop shell so Grok shows its installer path instead of the browser-only xAI key shortcut.
  (window as unknown as { ogb?: Record<string, unknown> }).ogb = { openInstallTerminal: vi.fn(async () => true), platform: "win32" };
  fx.api.mockReset();
  fx.api.mockResolvedValue({});
  fx.dispatch.mockReset();
  fx.config = { mengbotAccount: { connected: false } };
  fx.instances = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("self-configured models page layers", () => {
  it("renders the four layers in order and puts the real MengBot account card first", () => {
    render();
    expect($$("[data-own-layer]").map((element) => element.dataset.ownLayer)).toEqual(["official", "subscription", "api", "advanced"]);
    expect(host.querySelector("[data-own-layer=official] [data-mengbot-account]")).not.toBeNull();
    // The official account is never rendered as a generic openai-compat engine card again.
    expect(host.querySelector("[data-engine-card=mengbotAccount]")).toBeNull();
    expect(text()).toContain("MengBot official account");
    expect(text()).toContain("Subscription accounts · sign in directly");
    expect(text()).toContain("API vendors · API keys (pay as you go)");
    expect(text()).toContain("Custom and local access (advanced)");
  });

  it("keeps six fixed direct-login seats and renders their real install/login setup cards even before live rows arrive", () => {
    render();
    const seats = $$("[data-subscription-seat]");
    expect(seats.map((element) => element.dataset.subscriptionSeat)).toEqual(["claude", "chatgpt", "grok", "kimi", "google", "deepseek"]);
    expect(seats.every((element) => element.dataset.subscriptionSeatState === "signedOut")).toBe(true);
    expect(seats.every((element) => element.dataset.subscriptionSeatFallback === "true")).toBe(true);
    expect(host.querySelector("[data-own-subscription-count]")?.textContent).toBe("0 / 6 signed in");
    // No inert "not detected" placeholders: every seat is the same engine card setup UI as before.
    expect(text()).not.toContain("No matching app detected");
    expect(host.querySelector("[data-subscription-seat=claude] [data-engine-card=claude]")).not.toBeNull();
    expect(host.querySelector("[data-subscription-seat=chatgpt] [data-engine-card=codex]")).not.toBeNull();
    expect(host.querySelector("[data-subscription-seat=grok] [data-engine-card=grok]")).not.toBeNull();
    expect(host.querySelector("[data-subscription-seat=kimi] [data-engine-card=kimi]")).not.toBeNull();
    expect(host.querySelector("[data-subscription-seat=google] [data-engine-card=antigravity]")).not.toBeNull();
    expect(host.querySelector("[data-subscription-seat=deepseek] [data-engine-card=deepseek]")).not.toBeNull();
    // The setup panels carry the real install commands / sign-in entry points, not dead text.
    expect(host.querySelector("[data-subscription-seat=claude]")?.textContent).toContain("npm install -g @anthropic-ai/claude-code");
    expect(host.querySelector("[data-subscription-seat=chatgpt]")?.textContent).toContain("2 accounts");
    expect(host.querySelector("[data-subscription-seat=kimi]")?.textContent).toContain("irm https://code.kimi.com/kimi-code/install.ps1");
    expect(host.querySelector("[data-subscription-seat=deepseek]")?.textContent).toContain("npm install -g @deepseek-ai/dsh");
    // The API-key catalog rows and domestic presets stay out of the subscription layer.
    expect(host.querySelector("[data-own-layer=subscription] [data-key-row]")).toBeNull();
    expect(host.querySelector("[data-own-layer=subscription] input[type=password]")).toBeNull();
  });

  it("counts a really signed-in subscription seat and renders the existing account card inside layer two", () => {
    fx.instances = [claude()];
    render();
    expect(host.querySelector("[data-subscription-seat=claude]")?.getAttribute("data-subscription-seat-state")).toBe("signedIn");
    expect(host.querySelector("[data-own-layer=subscription] [data-engine-card=claude]")).not.toBeNull();
    expect(host.querySelector("[data-own-layer=subscription] [data-accounts=claude]")).not.toBeNull();
    expect(host.querySelector("[data-own-subscription-count]")?.textContent).toBe("1 / 6 signed in");
  });

  it("shows one deduplicated API vendor list, excluding official, restricted and unconnectable presets", () => {
    render();
    const list = host.querySelector("[data-api-vendor-list]")!;
    const ids = [...list.querySelectorAll<HTMLElement>("[data-api-vendor]")].map((element) => element.dataset.apiVendor);
    expect(ids).toHaveLength(28);
    expect(ids.filter((id) => id === "deepseek")).toHaveLength(1);
    expect(list.textContent).not.toContain("MengBot 聚合");
    expect(list.textContent).not.toContain("Token Plan");
    expect(list.textContent).not.toContain("WorkBuddy");
    expect(host.querySelector("[data-api-vendor=deepseek]")).not.toBeNull();
    expect(host.querySelector("[data-own-api-count]")?.textContent).toBe("0 / 28 vendors configured");
    // Vendor controls mount only when the row is opened.
    expect(host.querySelector("[data-api-vendor=openai] [data-key-input]")).toBeNull();
    flushSync(() => { const row = host.querySelector<HTMLDetailsElement>("[data-api-vendor=openai]")!; row.open = true; row.dispatchEvent(new Event("toggle", { bubbles: false })); });
    expect(host.querySelector("[data-api-vendor=openai] [data-key-input]")).not.toBeNull();
  });

  it("counts an existing top-level API key on its vendor card and puts configured vendors first", () => {
    fx.config = { mengbotAccount: { connected: false }, openai: { configured: true, last4: "a1b2" } };
    render();
    expect(host.querySelector("[data-own-api-count]")?.textContent).toBe("1 / 28 vendors configured");
    const first = host.querySelector("[data-api-vendor-list] [data-api-vendor]") as HTMLElement;
    expect(first.dataset.apiVendor).toBe("openai");
    expect(first.dataset.apiVendorConnected).toBe("true");
    expect(first.textContent).toContain("Configured");
    expect(first.textContent).not.toContain("Not configured");
  });

  it("filters the API directory by search without touching other layers", () => {
    render();
    const input = host.querySelector<HTMLInputElement>("[data-api-vendor-search]")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "kimi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const rows = $$("[data-api-vendor-list] [data-api-vendor]");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Kimi");
    expect($$("[data-subscription-seat]")).toHaveLength(6);
  });

  it("recognises a previously added preset endpoint as that vendor's configured API channel, with its controls", () => {
    fx.instances = [addedEndpoint("openai-compat-ds", "DeepSeek", "HTTPS://API.DEEPSEEK.COM/V1/")];
    render();
    expect(host.querySelector("[data-own-api-count]")?.textContent).toBe("1 / 28 vendors configured");
    const row = host.querySelector<HTMLElement>("[data-api-vendor=deepseek]")!;
    expect(row.dataset.apiVendorConnected).toBe("true");
    flushSync(() => { const details = row as unknown as HTMLDetailsElement; details.open = true; details.dispatchEvent(new Event("toggle", { bubbles: false })); });
    expect(row.querySelector("[data-added-endpoint=openai-compat-ds] [data-engine-card=openai-compat-ds]")).not.toBeNull();
    expect(row.querySelector("[data-vendor-key-channel=deepseek] [data-key-input]")).not.toBeNull();
    // Still one DeepSeek vendor row, and its subscription seat stays separate.
    expect($$("[data-api-vendor=deepseek]")).toHaveLength(1);
    expect($$("[data-subscription-seat=deepseek]")).toHaveLength(1);
  });

  it("keeps custom added endpoints under Advanced with full engine management, never in the API vendor list", () => {
    fx.instances = [addedEndpoint("openai-compat-custom", "My gateway", "https://gateway.example.test/v1")];
    render();
    const advanced = host.querySelector<HTMLElement>("#own-advanced-access")!;
    expect(advanced.querySelector("[data-advanced-added-endpoints] [data-added-endpoint=openai-compat-custom]")).not.toBeNull();
    expect(advanced.querySelector("[data-added-endpoint=openai-compat-custom] [data-engine-card=openai-compat-custom]")).not.toBeNull();
    expect(host.querySelector("[data-api-vendor-list] [data-added-endpoint=openai-compat-custom]")).toBeNull();
    expect(host.querySelector("[data-own-api-count]")?.textContent).toBe("0 / 28 vendors configured");
  });

  it("folds advanced access by default and moves restricted plan keys, custom endpoints and tool keys out of the API list", () => {
    render();
    const advanced = host.querySelector<HTMLDetailsElement>("#own-advanced-access")!;
    expect(advanced.open).toBe(false);
    expect(advanced.querySelector("[data-advanced-builtin-custom]")).not.toBeNull();
    expect(advanced.querySelector("[data-advanced-custom-form] [data-api-keys-other]")).not.toBeNull();
    // The custom-only form must not offer domestic presets again.
    expect(advanced.querySelector("[data-advanced-custom-form] [data-preset-filter]")).toBeNull();
    expect(advanced.querySelector("[data-advanced-tool-keys] [data-key-row=opencodeProviders]")).not.toBeNull();
    expect(advanced.querySelector("[data-restricted-vendor]")).not.toBeNull();
    expect(advanced.textContent).toContain("Tencent Token Plan");
    expect(host.querySelector("[data-api-vendor-list] [data-key-row=openaiCompat]")).toBeNull();
    expect(host.querySelector("[data-api-vendor-list] [data-key-row=opencodeProviders]")).toBeNull();
  });
});
