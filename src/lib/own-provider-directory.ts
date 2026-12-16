import { DOMESTIC_PRESETS, type DomesticPreset } from "@/components/OpenAiCompatServers";
import { engineReady } from "@/components/EngineLibrary";
import { deepseekHarnessPair, type DeepSeekHarnessPair } from "@/lib/engine-merge";
import { KEY_CATALOG, savedState, type KeyEntry } from "@/components/keys/key-catalog";
import type { ConfigStatus, InstanceInfo } from "@/state/store";

/** Which layer of the self-configured model page an engine instance belongs to.
 *  - official: the MengBot account instance, rendered once as the real account card;
 *  - api: API-key engines and every OpenAI-compatible endpoint, presented by the API vendor directory;
 *  - subscription: providers that can sign in with an existing account right here;
 *  - local: terminal CLI tools and engines that manage their own models, folded under Advanced. */
export type ProviderLayer = "official" | "api" | "subscription" | "local";

export interface DirectLoginSeat {
  id: "claude" | "chatgpt" | "grok" | "kimi" | "google" | "deepseek";
  driverKind: string;
  name: string;
}

/** The providers with an in-app login flow. Order is the order of the seats on the page. */
export const DIRECT_LOGIN_SEATS: readonly DirectLoginSeat[] = [
  { id: "claude", driverKind: "claudeAgent", name: "Claude" },
  { id: "chatgpt", driverKind: "codex", name: "ChatGPT · Codex" },
  { id: "grok", driverKind: "grokAgent", name: "Grok" },
  { id: "kimi", driverKind: "kimiAgent", name: "Kimi" },
  { id: "google", driverKind: "antigravityAgent", name: "Google Antigravity" },
  { id: "deepseek", driverKind: "deepseekAgent", name: "DeepSeek" },
];

const DIRECT_DRIVERS = new Set(DIRECT_LOGIN_SEATS.map((seat) => seat.driverKind));

export function providerLayer(instance: InstanceInfo): ProviderLayer {
  if (instance.instanceId === "mengbotAccount") return "official";
  // Native API-key engines and every openai-compat endpoint are surfaced by the API vendor cards,
  // never again as anonymous engine cards in the other layers.
  if (instance.access === "api" || instance.driverKind === "openai-compat" || instance.driverKind === "grok") return "api";
  if (DIRECT_DRIVERS.has(instance.driverKind)) return "subscription";
  return "local";
}

export function instancesInLayer(instances: readonly InstanceInfo[], layer: ProviderLayer): InstanceInfo[] {
  return instances.filter((instance) => providerLayer(instance) === layer);
}

/**
 * The subscription/app pair as the self-configured page can draw it: the subscription must be a live row of layer ②
 * and the app a live row of layer ④, which is where the two of them sit on that page. When only one half is live the
 * pair is null, so no row is ever dropped for a merge this page cannot show.
 */
export function seatMergePair(instances: readonly InstanceInfo[]): DeepSeekHarnessPair | null {
  const pair = deepseekHarnessPair(instances);
  if (!pair) return null;
  return providerLayer(pair.subscription) === "subscription" && providerLayer(pair.desktop) === "local" ? pair : null;
}

export function seatInstances(instances: readonly InstanceInfo[], seat: DirectLoginSeat): InstanceInfo[] {
  return instances.filter((instance) => instance.driverKind === seat.driverKind && providerLayer(instance) === "subscription");
}

/** True only when an account is really signed in here. An API key powering DeepSeek Harness does not count as a login. */
export function isSeatSignedIn(seat: DirectLoginSeat, rows: readonly InstanceInfo[]): boolean {
  return rows.some((instance) => {
    if (!engineReady(instance)) return false;
    if (seat.driverKind === "deepseekAgent") return instance.snapshot.account?.method === "login";
    return instance.snapshot.authenticated === true;
  });
}

function fallbackPlatform(): "darwin" | "win32" | "linux" {
  if (typeof window !== "undefined") {
    const platform = window.ogb?.platform;
    if (platform === "darwin" || platform === "win32" || platform === "linux") return platform;
  }
  if (typeof navigator !== "undefined") {
    if (navigator.userAgent.includes("Mac")) return "darwin";
    if (navigator.userAgent.includes("Win")) return "win32";
  }
  return "linux";
}

function fallbackInstance(seat: DirectLoginSeat, patch: Partial<InstanceInfo>): InstanceInfo {
  return {
    instanceId: seat.id, driverKind: seat.driverKind, displayName: seat.name, access: "subscription", enabled: true,
    models: { default: "", options: [] }, snapshot: { state: "unavailable" },
    ...patch,
  } as InstanceInfo;
}

/**
 * The six subscription agents are part of the product before any of them is installed or returned by the server.
 * These are the same default instances the engine registry would describe, with the install and sign-in metadata
 * the setup cards need. They are used only when the live instance list has no row for a seat (for example a stale
 * server that still reports only the MengBot account), so the layer keeps offering Install / Sign in instead of
 * collapsing into an inert "not detected" placeholder. Once the live rows arrive they are always preferred.
 */
export function fallbackSeatInstances(seat: DirectLoginSeat): InstanceInfo[] {
  switch (seat.id) {
    case "claude":
      return [fallbackInstance(seat, {
        instanceId: "claude", displayName: "Claude", cliDefault: "claude",
        authentication: { method: "paste-code", signOut: false },
        claudeAccount: { configDir: "", signInCommand: "claude auth login", signInShell: "sh", isDefault: true },
        install: {
          command: { darwin: "npm install -g @anthropic-ai/claude-code", linux: "npm install -g @anthropic-ai/claude-code", win32: "npm install -g @anthropic-ai/claude-code" },
          needsNode: true, docsUrl: "https://claude.com/claude-code", signInCommand: "claude",
        },
      })];
    case "chatgpt":
      return [
        fallbackInstance(seat, {
          instanceId: "codex", displayName: "Codex", cliDefault: "codex",
          authentication: { method: "device-code", signOut: false },
          install: {
            command: { darwin: "npm install -g @openai/codex", linux: "npm install -g @openai/codex", win32: "npm install -g @openai/codex" },
            needsNode: true, docsUrl: "https://github.com/openai/codex", signInCommand: "codex login",
          },
        }),
        fallbackInstance(seat, {
          instanceId: "chatgpt", displayName: "ChatGPT plan", snapshot: { state: "unavailable", chatgptPlan: true },
          authentication: { method: "browser-pkce", signOut: false },
        }),
      ];
    case "grok":
      return [fallbackInstance(seat, {
        instanceId: "grok", cliDefault: "grok", authentication: { method: "device-code", signOut: false },
        install: {
          command: { darwin: "curl -fsSL https://x.ai/cli/install.sh | bash", linux: "curl -fsSL https://x.ai/cli/install.sh | bash" },
          docsUrl: "https://x.ai/cli", signInCommand: "grok login",
        },
      })];
    case "kimi":
      return [fallbackInstance(seat, {
        instanceId: "kimi", cliDefault: "kimi", authentication: { method: "device-code", signOut: false },
        install: {
          command: {
            darwin: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash", linux: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash",
            win32: "irm https://code.kimi.com/kimi-code/install.ps1 | iex",
          },
          docsUrl: "https://moonshotai.github.io/kimi-code/en/guides/getting-started.html", signInCommand: "kimi login",
        },
      })];
    case "google": {
      const size = fallbackPlatform() === "darwin" ? 114_147_623 : fallbackPlatform() === "win32" ? 131_267_135 : 336_846_435;
      return [fallbackInstance(seat, {
        instanceId: "antigravity", displayName: "Google Gemini (Antigravity)", cliDefault: "agy",
        authentication: { method: "browser", signOut: false },
        install: { docsUrl: "https://github.com/agentclientprotocol/registry/tree/main/antigravity-acp", managed: { label: "Install official Antigravity", downloadBytes: size } },
      })];
    }
    case "deepseek":
      return [fallbackInstance(seat, {
        instanceId: "deepseek", displayName: "DeepSeek Harness", cliDefault: "dsh",
        authentication: { method: "paste-code", signOut: false },
        install: {
          command: { darwin: "npm install -g @deepseek-ai/dsh", linux: "npm install -g @deepseek-ai/dsh", win32: "npm install -g @deepseek-ai/dsh" },
          needsNode: true, docsUrl: "https://github.com/deepseek-ai/deepseek-harness", settings: "connections",
        },
      })];
  }
}

export type ApiVendorCategory = "model" | "cloud" | "aggregator" | "tool";

export interface ApiVendor {
  id: string;
  name: string;
  category: ApiVendorCategory;
  /** Credentials stored in the top-level key catalog (KEY_CATALOG / config). */
  keyEntries: readonly KeyEntry[];
  /** A China-hosted OpenAI-compatible preset, added as a dynamic openai-compat instance. */
  preset?: DomesticPreset;
  recommended: boolean;
  free: boolean;
  /** Extra aliases for searching. */
  words: readonly string[];
}

const KEY_VENDOR_INFO: Readonly<Record<string, { category: ApiVendorCategory; recommended?: boolean; words?: readonly string[] }>> = {
  openai: { category: "model", recommended: true },
  anthropic: { category: "model", recommended: true },
  xai: { category: "model", words: ["grok"] },
  openrouter: { category: "aggregator", recommended: true },
  mistral: { category: "model" },
  cerebras: { category: "cloud" },
  groq: { category: "cloud" },
  greenference: { category: "cloud" },
  meta: { category: "model" },
  deepseek: { category: "model", recommended: true, words: ["深度求索"] },
  opencodeGo: { category: "tool", words: ["opencode", "zen", "go"] },
};

/** Rows in the AI section that are not a vendor: generic containers and the built-in custom endpoint slot. */
const NON_VENDOR_KEY_IDS = new Set(["openaiCompat", "opencodeProviders"]);

export function normalizeVendorUrl(url: string | undefined): string {
  return (url ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function categoryOfPreset(preset: DomesticPreset): ApiVendorCategory {
  if (preset.kind === "aggregator") return "aggregator";
  if (preset.kind === "cloud") return "cloud";
  return "model";
}

/** A vendor that sells both a subscription and an API key is one brand with two channels. The API key channel
 *  lives here; the subscription channel is a seat in the direct-login layer. */
const PRESET_KEY_MATCHERS: Readonly<Record<string, RegExp>> = {
  deepseek: /deepseek/i,
};

function buildApiVendors(): ApiVendor[] {
  const keyEntries = KEY_CATALOG.filter((entry) => entry.section === "ai" && entry.kind === "key" && !NON_VENDOR_KEY_IDS.has(entry.id));
  const merged = new Set<string>();
  const vendors: ApiVendor[] = [];
  for (const preset of DOMESTIC_PRESETS) {
    // MengBot itself is the official account card. A personal plan key is a restricted, non-bot channel kept
    // in Advanced. A preset without a URL cannot be connected with one key yet, so it is not offered as a vendor.
    if (preset.kind === "aggregator" || preset.plan === true || !preset.url.trim()) continue;
    const matchedKey = keyEntries.find((entry) => PRESET_KEY_MATCHERS[entry.id]?.test(preset.name));
    if (matchedKey) merged.add(matchedKey.id);
    const info = matchedKey ? KEY_VENDOR_INFO[matchedKey.id] : undefined;
    vendors.push({
      id: matchedKey ? matchedKey.id : `preset:${preset.name}`,
      name: preset.name,
      category: info?.category ?? categoryOfPreset(preset),
      keyEntries: matchedKey ? [matchedKey] : [],
      preset,
      recommended: preset.recommended === true || info?.recommended === true,
      free: preset.free === true,
      words: [preset.name, preset.brand.label, ...(info?.words ?? [])],
    });
  }
  for (const entry of keyEntries) {
    if (merged.has(entry.id)) continue;
    const info = KEY_VENDOR_INFO[entry.id] ?? { category: "model" as const };
    vendors.push({
      id: entry.id,
      name: entry.name,
      category: info.category,
      keyEntries: [entry],
      recommended: info.recommended === true,
      free: false,
      words: [entry.name, ...entry.words, ...(info.words ?? [])],
    });
  }
  return vendors;
}

/** The one deduplicated API vendor directory (MengBot official account and restricted plan keys excluded). */
export const API_VENDORS: readonly ApiVendor[] = buildApiVendors();

/** Preset vendors deliberately kept out of the normal API directory but still manageable here. */
export const RESTRICTED_PRESETS: readonly DomesticPreset[] = DOMESTIC_PRESETS.filter((preset) => preset.plan === true);

export function matchingPresetInstances(preset: DomesticPreset, instances: readonly InstanceInfo[]): Array<InstanceInfo & { url?: string }> {
  const target = normalizeVendorUrl(preset.url);
  if (!target) return [];
  return instances.filter((instance): instance is InstanceInfo & { url?: string } => normalizeVendorUrl((instance as InstanceInfo & { url?: string }).url) === target);
}

export function isKeyEntryConnected(entry: KeyEntry, config: ConfigStatus | null | undefined): boolean {
  const saved = savedState(entry, config);
  return saved.configured || saved.included === true;
}

export function isApiVendorConnected(vendor: ApiVendor, instances: readonly InstanceInfo[], config: ConfigStatus | null | undefined): boolean {
  if (vendor.keyEntries.some((entry) => isKeyEntryConnected(entry, config))) return true;
  return vendor.preset ? matchingPresetInstances(vendor.preset, instances).length > 0 : false;
}

const KEY_ENTRY_SEAT: Readonly<Record<string, DirectLoginSeat["id"]>> = {
  openai: "chatgpt",
  anthropic: "claude",
  xai: "grok",
  deepseek: "deepseek",
};

const PRESET_SEAT: ReadonlyArray<{ pattern: RegExp; seat: DirectLoginSeat["id"] }> = [
  { pattern: /kimi/i, seat: "kimi" },
  { pattern: /deepseek/i, seat: "deepseek" },
];

/** If this API-key vendor also sells a subscription that signs in directly, which seat would that be? */
export function subscriptionSeatForVendor(vendor: ApiVendor): DirectLoginSeat | undefined {
  for (const entry of vendor.keyEntries) {
    const id = KEY_ENTRY_SEAT[entry.id];
    if (id) return DIRECT_LOGIN_SEATS.find((seat) => seat.id === id);
  }
  if (vendor.preset) {
    const found = PRESET_SEAT.find((candidate) => candidate.pattern.test(vendor.preset!.name));
    if (found) return DIRECT_LOGIN_SEATS.find((seat) => seat.id === found.seat);
  }
  return undefined;
}

export interface OwnProviderSummary {
  subscriptionSignedIn: number;
  subscriptionSeats: number;
  apiConfigured: number;
  apiTotal: number;
}

/** Counts shown on the page and on the home card. Every number comes from the same records that draw the cards. */
export function summarizeOwnProviders(instances: readonly InstanceInfo[], config: ConfigStatus | null | undefined): OwnProviderSummary {
  const subscriptionSignedIn = DIRECT_LOGIN_SEATS.filter((seat) => isSeatSignedIn(seat, seatInstances(instances, seat))).length;
  return {
    subscriptionSignedIn,
    subscriptionSeats: DIRECT_LOGIN_SEATS.length,
    apiConfigured: API_VENDORS.filter((vendor) => isApiVendorConnected(vendor, instances, config)).length,
    apiTotal: API_VENDORS.length,
  };
}
