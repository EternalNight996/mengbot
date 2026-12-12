import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/store";
import { WORKSPACE_CREDENTIAL_ENV } from "../../../server/credential-env.ts";
import { CREDENTIAL_TARGETS, credentialConfigPatch, desktopCredentialSlot, isConfigCredentialTarget, type CredentialTargetId } from "../../../shared/credential-request";
import { KEY_CATALOG, KEY_GROUPS, KEY_SECTIONS, keyEntry, keyForInstance, keyMatches, looksLikeOtherKey, savedState, type KeyId } from "./key-catalog";

const NOT_A_PERSONS_KEY: Record<string, string> = {
  MB_ACCOUNT_TOKEN: "the MengBot account device grant, held by the desktop main process",
  MB_ANTHROPIC_API_URL: "the address the Anthropic key goes to, set by a hosted install",
  MB_HOSTED_MODEL_TOKEN: "a hosted install's model token",
  MB_HOSTED_MODELS: "a hosted install's model list",
  MB_COMPOSIO_BROKER_TOKEN: "MengBot Cloud's connected-apps broker",
  MB_CLOUD_BOAT_TOKEN: "MengBot Cloud's included computers",
  MB_CLOUD_VOICE_TOKEN: "MengBot Cloud's included voice",
  MB_CLOUD_DECIDER_TOKEN: "MengBot Cloud's included decisions",
  MB_CLOUD_AI_TOKEN: "MengBot Cloud's included AI",
  MB_CLOUD_X_TOKEN: "MengBot Cloud's included X research",
  MB_CLOUD_CONNECTED_APPS_GRANT: "MengBot Cloud's connected apps",
  MB_BROWSER_CONNECTION: "the app's own browser, not a credential",
  MB_USER_DATA: "the app's own data folder, not a credential",
  MB_BOAT_API: "the Boat address, not a credential",
};

const electron = (file: string) => readFileSync(new URL(`../../../electron/${file}`, import.meta.url), "utf8");

beforeEach(() => setLocale("en"));

describe("every credential has one home on the keys page", () => {
  it("files each workspace credential under exactly one row, in one section", () => {
    for (const env of WORKSPACE_CREDENTIAL_ENV) {
      const rows = KEY_CATALOG.filter((entry) => entry.env.includes(env)).map((entry) => entry.id);
      if (env in NOT_A_PERSONS_KEY) expect(rows, env).toEqual([]);
      else expect(rows, env).toHaveLength(1);
    }
    for (const entry of KEY_CATALOG) expect(KEY_SECTIONS.map((section) => section.id)).toContain(entry.section);
    expect(new Set(KEY_CATALOG.map((entry) => entry.id)).size).toBe(KEY_CATALOG.length);
  });

  it("covers every key the desktop keeps in its encrypted store, saving the ones with a row through that store", () => {
    const stored = [...electron("workspace-credentials.mjs").matchAll(/name: "(\w+)", env: "(\w+)"/g)].map(([, name, env]) => ({ name: name!, env: env! }));
    const patched = [...electron("credential-patch.mjs").matchAll(/^ {2}(\w+): \(value\) =>/gm)].map(([, name]) => name!);
    expect(stored.length).toBeGreaterThan(10);
    for (const { name, env } of stored) {
      const home = KEY_CATALOG.find((entry) => entry.env.includes(env));
      expect(home, name).toBeDefined();
      if (home?.target) expect(home.target.slot, name).toBe(name);
    }
    const homed = (name: string) => KEY_CATALOG.some((entry) => entry.target?.slot === name)
      || stored.some((row) => row.name === name && KEY_CATALOG.some((entry) => entry.env.includes(row.env)));
    for (const name of patched) expect(homed(name), name).toBe(true);
  });

  // A key saved from a bot's card lands exactly where its Settings row puts it: the same desktop slot, or the same config.
  it("covers every credential a bot can ask for in a chat, saved where Settings saves it", () => {
    const homes: Partial<Record<CredentialTargetId, KeyId>> = {
      xaiApiKey: "xai", boxToken: "box", opencodeGoApiKey: "opencodeGo", ttsKey: "elevenlabs", fishAudioKey: "fishAudio", geminiTtsKey: "geminiTts",
      ttsCompatKey: "ttsCompat",
      transcribeCompatKey: "transcribeCompat",
      openaiImageApiKey: "imageOpenai", composioApiKey: "composio", openaiApiKey: "openai",
      anthropicApiKey: "anthropic", openrouterApiKey: "openrouter", mistralApiKey: "mistral", cerebrasApiKey: "cerebras", groqApiKey: "groq",
      greenferenceApiKey: "greenference", metaApiKey: "meta", deepseekApiKey: "deepseek",
    };
    // A password-vault target keeps no key row of its own: Logins sets it up, and the keys page only points there.
    for (const name of Object.keys(CREDENTIAL_TARGETS) as CredentialTargetId[]) {
      const id = homes[name];
      if (!id) {
        expect(isConfigCredentialTarget(name), name).toBe(false);
        expect(keyEntry("bitwarden"), name).toMatchObject({ kind: "elsewhere", opens: "logins" });
        expect(keyEntry("bitwarden").target, name).toBeUndefined();
        expect(desktopCredentialSlot(name), name).toBeNull();
        continue;
      }
      const entry = keyEntry(id);
      expect(desktopCredentialSlot(name), name).toBe(entry.target?.slot ?? null);
      if (isConfigCredentialTarget(name)) expect(credentialConfigPatch(name, "k"), name).toEqual(entry.target!.patch("k", true));
    }
  });

  it("puts the Cloud first in Computers, and Bitwarden where 1Password was", () => {
    const computers = KEY_CATALOG.filter((entry) => entry.section === "computers").map((entry) => entry.id);
    expect(computers).toEqual(["mengbotCloud", "box", "vps", "bitwarden"]);
    expect(keyEntry("bitwarden")).toMatchObject({ name: "Bitwarden", kind: "elsewhere", opens: "logins", whereKey: "keys.where.logins" });
    expect(t(keyEntry("bitwarden").purposeKey)).toContain("Bitwarden");
  });

  it("leads Apps and tools with MengBot and MCP side by side", () => {
    const apps = KEY_CATALOG.filter((entry) => entry.section === "apps");
    expect(apps.map((entry) => entry.id)).toEqual(["mengbotProtocol", "mcp", "composio", "treg", "postiz"]);
    expect(apps.filter((entry) => entry.top).map((entry) => entry.id)).toEqual(["mengbotProtocol", "mcp"]);
    expect(keyEntry("mcp")).toMatchObject({ kind: "elsewhere", plugins: "mcp" });
  });

  it("puts a China-hosted realtime voice row first in Voice and calls", () => {
    const voice = KEY_CATALOG.filter((entry) => entry.section === "voice");
    expect(voice[0]).toMatchObject({ id: "liveDomestic", kind: "uses", uses: "liveKey" });
    expect(t(voice[0]!.labelKey)).toContain("realtime voice");
    const config = { live: { configured: true, keySource: "live" } } as ConfigStatus;
    expect(savedState(voice[0]!, config)).toEqual({ configured: true });
  });

  it("keeps the judgement model in one place, and pictures in a section of their own", () => {
    // Judgement and extraction is configured in Settings, so this page only points at it: no second set of fields.
    const decisions = KEY_CATALOG.filter((entry) => entry.section === "decisions");
    expect(decisions.map((entry) => entry.id)).toEqual(["deciderHelper"]);
    // The row is the configuration itself (a panel), not a pointer at a Settings screen that no longer exists.
    expect(decisions[0]).toMatchObject({ kind: "panel" });
    expect(decisions[0]!.opens).toBeUndefined();
    expect(decisions[0]!.env).toEqual(["MB_JEV_API_KEY", "MB_OPENROUTER_DECIDER_KEY", "MB_WORKERS_AI_TOKEN"]);
    // Pictures are their own section, never mixed in with the judgement model.
    const pictures = KEY_CATALOG.filter((entry) => entry.section === "pictures");
    expect(pictures.map((entry) => entry.id)).toEqual(["wanxImage", "siliconflowImage", "volcengineImage", "volcenginePlanImage", "imageOpenai", "videoModel", "imageCustom"]);
    expect(pictures.every((entry) => entry.group === undefined)).toBe(true);
    // No row anywhere else carries a decision or picture key now.
    expect(KEY_CATALOG.filter((entry) => entry.section !== "decisions" && entry.section !== "pictures")
      .filter((entry) => entry.env.some((env) => env.includes("DECIDER") || env === "MB_WORKERS_AI_TOKEN" || env.includes("IMAGE")))).toEqual([]);
    expect(KEY_GROUPS.map((group) => t(group.titleKey))).toEqual(["Helpers: judgement and extraction", "Pictures", "Calls", "Speech", "Other clients (manual key)"]);
    // Custom is a real connection now, not a pointer to another page: its key has a home of its own.
    expect(keyEntry("imageCustom")).toMatchObject({ kind: "elsewhere", opens: "engines" });
    expect(keyEntry("imageCustom").whereKey).toBe("keys.where.imageModels");
  });

  it("calls a picture preset connected when its vendor's address is the saved one, whatever path or model", () => {
    const entry = keyEntry("volcengineImage");
    const saved = (customUrl: string, customModel: string) =>
      ({ imageGen: { provider: "custom", configured: true, customUrl, customModel } }) as ConfigStatus;
    expect(savedState(entry, saved("https://ark.cn-beijing.volces.com/api/v3", "doubao-seedream-5-0-pro-260628"))).toEqual({ configured: true });
    expect(savedState(entry, saved("https://ark.cn-beijing.volces.com/api/plan/v3", "doubao-seedream-5-0-flash-260915"))).toEqual({ configured: true });
    // Another vendor's address belongs to that vendor's row, not this one.
    expect(savedState(entry, saved("https://api.siliconflow.cn/v1", "Kwai-Kolors/Kolors"))).toEqual({ configured: false });
  });

  it("names each section plainly and says what each row is for in one line", () => {
    expect(KEY_SECTIONS.map((section) => t(section.titleKey))).toEqual([
      "AI providers", "Your own model servers", "Voice and calls", "Computers and browser", "Apps and tools",
      "Judgement and extraction", "Pictures",
    ]);
    for (const entry of KEY_CATALOG) {
      const purpose = t(entry.purposeKey);
      expect(purpose, entry.id).not.toBe(entry.purposeKey);
      expect(purpose, entry.id).not.toContain("\n");
      expect(purpose.length, entry.id).toBeLessThanOrEqual(80);
    }
    for (const section of KEY_SECTIONS) expect(KEY_CATALOG.some((entry) => entry.section === section.id), section.id).toBe(true);
  });

  it("keeps the OpenAI key once: live calls point at it instead of holding a copy", () => {
    const live = keyEntry("liveCalls");
    expect(live).toMatchObject({ section: "voice", kind: "uses", uses: "openai" });
    expect(live.target).toBeUndefined();
    expect(live.env).toEqual([]);
    const config = { openai: { configured: true, last4: "a1b2" } } as ConfigStatus;
    expect(savedState(live, config)).toEqual({ configured: true, last4: "a1b2" });
    expect(t(live.labelKey)).toBe("OpenAI key");
    expect(t(keyEntry("openai").labelKey)).toBe("OpenAI API key");
  });
});

describe("searching the keys", () => {
  const found = (query: string) => KEY_CATALOG.filter((entry) => keyMatches(entry, query)).map((entry) => entry.id);

  it("matches a provider's name, what the key is for, and its section's title", () => {
    expect(found("fish")).toEqual(["fishAudio"]);
    expect(found("ElevenLabs")).toEqual(["elevenlabs"]);
    expect(found("Computers and browser")).toEqual(["mengbotCloud", "box", "vps", "bitwarden"]);
    expect(found("voice")).toEqual(expect.arrayContaining(["liveCalls", "liveKey", "elevenlabs", "fishAudio"]));
    expect(found("openai")).toEqual(expect.arrayContaining(["openai", "liveCalls", "liveKey", "imageOpenai"]));
    expect(found("gmail")).toEqual(["composio"]);
    expect(found("gemini")).toEqual(["openaiCompat", "geminiTts"]);
    expect(found("no such key anywhere")).toEqual([]);
  });
});

describe("a key pasted into the wrong row", () => {
  it("names the provider the key belongs to", () => {
    expect(looksLikeOtherKey(keyEntry("openai"), "sk-ant-api03-abcdefghijkl")?.id).toBe("anthropic");
    expect(looksLikeOtherKey(keyEntry("box"), "sk-proj-abcdefghijkl")?.id).toBe("openai");
    expect(looksLikeOtherKey(keyEntry("liveCalls"), "gsk_abcdefghijkl")?.id).toBe("groq");
    expect(looksLikeOtherKey(keyEntry("composio"), "boat_abcdefghijkl")?.id).toBe("box");
  });

  it("stays quiet for the row's own key and for keys with no telling shape", () => {
    expect(looksLikeOtherKey(keyEntry("openai"), "sk-proj-abcdefghijkl")).toBeNull();
    expect(looksLikeOtherKey(keyEntry("imageOpenai"), "sk-proj-abcdefghijkl")).toBeNull();
    expect(looksLikeOtherKey(keyEntry("deepseek"), "sk-plain-legacy-shaped-key")).toBeNull();
    expect(looksLikeOtherKey(keyEntry("mistral"), "a-key-with-no-prefix")).toBeNull();
    expect(looksLikeOtherKey(keyEntry("openai"), "")).toBeNull();
  });
});

describe("engines that run on a key", () => {
  it("find the row that holds their key", () => {
    expect(keyForInstance("claudeApi")).toBe("anthropic");
    expect(keyForInstance("xaiApi")).toBe("xai");
    expect(keyForInstance("deepseek")).toBe("deepseek");
    expect(keyForInstance("claude")).toBeUndefined();
    expect(keyForInstance(undefined)).toBeUndefined();
  });
});
