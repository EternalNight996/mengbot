import { describe, expect, it } from "vitest";
import {
  API_VENDORS, DIRECT_LOGIN_SEATS, RESTRICTED_PRESETS, fallbackSeatInstances, isApiVendorConnected, isSeatSignedIn, providerLayer, seatInstances, summarizeOwnProviders, subscriptionSeatForVendor,
} from "./own-provider-directory";
import type { ConfigStatus, InstanceInfo } from "@/state/store";

type InstancePatch = Omit<Partial<InstanceInfo>, "snapshot"> & { snapshot?: Partial<InstanceInfo["snapshot"]> };

function instance(driverKind: string, patch: InstancePatch = {}): InstanceInfo {
  const { snapshot, ...rest } = patch;
  return {
    instanceId: `${driverKind}-1`, driverKind, displayName: driverKind, access: "subscription",
    models: { default: "", options: [] },
    snapshot: { state: "available", authenticated: true, ...snapshot },
    ...rest,
  } as unknown as InstanceInfo;
}

const config = (value: Record<string, unknown> = {}) => value as unknown as ConfigStatus;

describe("self-configured provider directory model", () => {
  it("publishes one deduplicated API vendor directory without official, custom or restricted entries", () => {
    expect(API_VENDORS).toHaveLength(28);
    expect(new Set(API_VENDORS.map((vendor) => vendor.id)).size).toBe(API_VENDORS.length);
    const names = API_VENDORS.map((vendor) => vendor.name).join("\n");
    expect(names).not.toMatch(/MengBot 聚合/);
    expect(names).not.toMatch(/Token Plan/);
    expect(names).not.toMatch(/WorkBuddy/);
    // DeepSeek has one API vendor card even though it carries both a general endpoint and a Harness key.
    const deepseek = API_VENDORS.filter((vendor) => /deepseek/i.test(vendor.name));
    expect(deepseek).toHaveLength(1);
    expect(deepseek[0]!.preset?.url).toBe("https://api.deepseek.com/v1");
    expect(deepseek[0]!.keyEntries.map((entry) => entry.id)).toEqual(["deepseek"]);
    // Generic containers are not vendors and live under Advanced instead.
    expect(API_VENDORS.some((vendor) => vendor.keyEntries.some((entry) => ["openaiCompat", "opencodeProviders"].includes(entry.id)))).toBe(false);
    expect(RESTRICTED_PRESETS.length).toBeGreaterThan(0);
    expect(RESTRICTED_PRESETS.every((preset) => preset.plan === true)).toBe(true);
  });

  it("gives one brand one API vendor entry while keeping genuine dual-channel brands linked to their sign-in seat", () => {
    const byName = (pattern: RegExp) => API_VENDORS.find((vendor) => pattern.test(vendor.name))!;
    expect(subscriptionSeatForVendor(byName(/deepseek/i))?.id).toBe("deepseek");
    expect(subscriptionSeatForVendor(byName(/kimi/i))?.id).toBe("kimi");
    expect(subscriptionSeatForVendor(byName(/^OpenAI$/))?.id).toBe("chatgpt");
    expect(subscriptionSeatForVendor(byName(/Anthropic/i))?.id).toBe("claude");
    expect(subscriptionSeatForVendor(byName(/OpenRouter/i))).toBeUndefined();
  });

  it("routes engine instances to the layer that owns their credential", () => {
    expect(providerLayer(instance("openai-compat", { instanceId: "mengbotAccount", access: "api", displayName: "MengBot 账号" }))).toBe("official");
    expect(providerLayer(instance("openai-compat", { instanceId: "openai-compat-abc", access: "api", url: "https://api.deepseek.com/v1" } as never))).toBe("api");
    expect(providerLayer(instance("openai", { access: "api" }))).toBe("api");
    expect(providerLayer(instance("claudeAgent", { instanceId: "claudeApi", access: "api" }))).toBe("api");
    expect(providerLayer(instance("claudeAgent", { instanceId: "claude" }))).toBe("subscription");
    expect(providerLayer(instance("codex", { instanceId: "codex" }))).toBe("subscription");
    expect(providerLayer(instance("deepseekAgent", { instanceId: "deepseek" }))).toBe("subscription");
    expect(providerLayer(instance("opencodeGo", { instanceId: "opencodeGo" }))).toBe("local");
    expect(providerLayer(instance("cursorAgent", { instanceId: "cursor" }))).toBe("local");
  });

  it("counts a subscription seat only when its account is really signed in, never for an API-key fallback", () => {
    const deepseek = DIRECT_LOGIN_SEATS.find((seat) => seat.id === "deepseek")!;
    const apiKeyMode = [instance("deepseekAgent", { instanceId: "deepseek", snapshot: { authenticated: true, account: { method: "api-key" } } })];
    const loginMode = [instance("deepseekAgent", { instanceId: "deepseek", snapshot: { authenticated: true, account: { method: "login" } } })];
    expect(isSeatSignedIn(deepseek, seatInstances(apiKeyMode, deepseek))).toBe(false);
    expect(isSeatSignedIn(deepseek, seatInstances(loginMode, deepseek))).toBe(true);
    const claude = DIRECT_LOGIN_SEATS.find((seat) => seat.id === "claude")!;
    expect(isSeatSignedIn(claude, seatInstances([instance("claudeAgent", { instanceId: "claude" })], claude))).toBe(true);
    expect(isSeatSignedIn(claude, seatInstances([instance("claudeAgent", { instanceId: "claude", snapshot: { authenticated: false } })], claude))).toBe(false);
    expect(isSeatSignedIn(claude, seatInstances([instance("claudeAgent", { instanceId: "claudeApi", access: "api" })], claude))).toBe(false);
  });

  it("gives every direct-login seat real installable setup metadata when the live instance list has no row yet", () => {
    for (const seat of DIRECT_LOGIN_SEATS) {
      const rows = fallbackSeatInstances(seat);
      expect(rows.length, seat.id).toBeGreaterThan(0);
      expect(rows.every((row) => row.driverKind === seat.driverKind), seat.id).toBe(true);
      expect(rows.every((row) => row.access === "subscription" && row.snapshot.state === "unavailable"), seat.id).toBe(true);
      expect(rows.some((row) => row.install && (row.install.command || row.install.managed || row.install.docsUrl)), seat.id).toBe(true);
      expect(isSeatSignedIn(seat, rows), seat.id).toBe(false);
    }
    const byId = (id: string) => fallbackSeatInstances(DIRECT_LOGIN_SEATS.find((seat) => seat.id === id)!);
    expect(byId("claude")[0]).toMatchObject({ instanceId: "claude", cliDefault: "claude", authentication: { method: "paste-code" }, install: { signInCommand: "claude" } });
    expect(byId("claude")[0]!.install!.command?.win32).toContain("@anthropic-ai/claude-code");
    // ChatGPT keeps both previously shown accounts (Codex device sign-in + ChatGPT plan browser sign-in).
    expect(byId("chatgpt").map((row) => row.instanceId)).toEqual(["codex", "chatgpt"]);
    expect(byId("chatgpt")[0]!.install!.command?.linux).toContain("@openai/codex");
    expect(byId("grok")[0]!.install!.signInCommand).toBe("grok login");
    expect(byId("kimi")[0]!.install!.command?.win32).toContain("kimi-code");
    expect(byId("google")[0]!.install!.managed?.downloadBytes).toBeGreaterThan(0);
    expect(byId("deepseek")[0]!.install!.command?.linux).toContain("@deepseek-ai/dsh");
  });

  it("derives connected API vendors once per brand from both key slots and added preset endpoints", () => {
    const empty = summarizeOwnProviders([], config());
    expect(empty).toEqual({ subscriptionSignedIn: 0, subscriptionSeats: 6, apiConfigured: 0, apiTotal: 28 });
    const byName = (pattern: RegExp) => API_VENDORS.find((vendor) => pattern.test(vendor.name))!;
    const deepseek = byName(/deepseek/i);
    expect(isApiVendorConnected(deepseek, [], config())).toBe(false);
    // The top-level DeepSeek key (DeepSeek Harness) marks the brand configured.
    expect(isApiVendorConnected(deepseek, [], config({ deepseek: { configured: true, last4: "1234" } }))).toBe(true);
    // A previously added DeepSeek OpenAI-compatible endpoint marks the same single vendor configured too.
    const added = instance("openai-compat", { instanceId: "openai-compat-old", access: "api", url: "HTTPS://API.DEEPSEEK.COM/V1/", displayName: "DeepSeek" } as never);
    expect(isApiVendorConnected(deepseek, [added], config())).toBe(true);
    // Both channels configured still counts DeepSeek only once.
    const both = summarizeOwnProviders([added], config({ deepseek: { configured: true } }));
    expect(both.apiConfigured).toBe(1);
    // The MengBot account instance is official and never turns its aggregate preset into an API vendor.
    const official = instance("openai-compat", { instanceId: "mengbotAccount", access: "api", url: "https://apikey.mengbot.com.cn/api/v1" } as never);
    expect(summarizeOwnProviders([official], config()).apiConfigured).toBe(0);
  });

  it("counts signed-in subscription seats and configured API vendors for the summary without legacy key slots", () => {
    const instances = [
      instance("openai-compat", { instanceId: "mengbotAccount", access: "api", displayName: "MengBot 账号" }),
      instance("claudeAgent", { instanceId: "claude" }),
      instance("openai", { instanceId: "openai", access: "api", snapshot: { authenticated: true } }),
    ];
    const summary = summarizeOwnProviders(instances, config({ elevenlabs: { configured: true }, box: { configured: true } }));
    expect(summary.subscriptionSignedIn).toBe(1);
    expect(summary.apiConfigured).toBe(0);
    expect(summary.apiTotal).toBe(28);
    expect(summary.subscriptionSeats).toBe(6);
  });
});
