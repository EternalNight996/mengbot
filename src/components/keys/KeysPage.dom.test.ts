// @vitest-environment happy-dom
import { createElement, Fragment } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { siteRoot } from "@/lib/site-domain";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  instances: [] as unknown[],
  listeners: new Set<() => void>(),
  api: vi.fn(),
  dispatch: vi.fn(),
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
      return { state: { ...actual.initialState, config, instances: fx.instances as never }, dispatch: fx.dispatch };
    },
  };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/live-call-media", () => ({ dismissLiveNotice: vi.fn() }));

const { AiProviderAccounts, KeysPage } = await import("./KeysPage");
const { track } = await import("@/lib/analytics");
const { BOAT_OFFER, boatClaimMailto } = await import("@/lib/boat-offer");
const { BOAT_OFFER_NOTICE } = await import("@/lib/notices");
const { applyBrand, DEFAULT_BRAND } = await import("@/lib/brand");
const { LiveKeyNeeded } = await import("../LiveKeyNeeded");
const { openKeySettings } = await import("./key-focus");

/** Panels on the AI page fetch their own metadata; these assertions are about what a person's click saves. */
const IGNORED_REQUESTS = new Set(["/api/vendor-bundles", "/api/aggregate/usage"]);
const personCalls = () => fx.api.mock.calls.filter(([path]) => !IGNORED_REQUESTS.has(path as string));

let host: HTMLDivElement;
let root: Root;

function setConfig(config: Record<string, unknown>) {
  fx.config = config;
  for (const listener of Array.from(fx.listeners)) listener();
}

const render = (...children: Array<() => ReturnType<typeof createElement>>) =>
  flushSync(() => root.render(createElement(Fragment, null, ...children.map((child) => child()))));
const page = () => render(() => createElement(KeysPage, { key: "page" }));
const aiPage = () => render(() => createElement(AiProviderAccounts, { key: "ai" }));
const row = (id: string) => host.querySelector<HTMLElement>(`[data-key-row="${id}"]`);
const rowsShown = () => [...host.querySelectorAll<HTMLElement>("[data-key-row]")].filter((element) => !element.closest("[hidden]")).map((element) => element.dataset.keyRow);
const section = (id: string) => host.querySelector<HTMLElement>(`[data-keys-section="${id}"]`)!;
const expanded = (id: string) => section(id).querySelector("button[aria-expanded]")!.getAttribute("aria-expanded");

function type(input: HTMLInputElement, value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function paste(input: HTMLInputElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  flushSync(() => input.dispatchEvent(event));
}

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.dispatch.mockReset();
  fx.dispatch.mockImplementation((action: { type: string; config?: Record<string, unknown> }) => {
    if (action.type === "configStatus") setConfig(action.config!);
  });
  fx.config = { composio: { configured: false }, box: { configured: false }, vps: { configured: false, sshAlias: "" } };
  fx.instances = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("the keys page", () => {
  it("groups the keys into plain sections, all of them folded until one has something configured", () => {
    page();
    // The AI providers live on the model providers page now, not on the keys page.
    expect([...host.querySelectorAll<HTMLElement>("[data-keys-section]")].map((element) => element.dataset.keysSection))
      .toEqual(["servers", "voice", "computers", "apps", "decisions", "pictures"]);
    expect(expanded("voice")).toBe("false");
    expect(rowsShown()).not.toContain("openai");
    flushSync(() => section("voice").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(expanded("voice")).toBe("true");
    expect(rowsShown()).toContain("liveDomestic");
    expect(rowsShown()).not.toContain("elevenlabs");
    // And they still all exist, on their own page.
    aiPage();
    expect(rowsShown()).toContain("openai");
    expect(rowsShown()).toContain("anthropic");
    expect(rowsShown()).not.toContain("elevenlabs");
  });

  it("puts the one-vendor, one-key panel at the top of AI, where every capability it fills is decided", () => {
    aiPage();
    // The account card comes first: sign in once, then every model below works without a pasted key.
    expect(section("ai").querySelector("[data-mengbot-account]")).not.toBeNull();
    expect(section("ai").querySelector("[data-vendor-bundle]")).not.toBeNull();
    // Voice keeps its own provider list; the bundle panel never duplicates itself there.
    page();
    flushSync(() => section("voice").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect(section("voice").querySelector("[data-vendor-bundle]")).toBeNull();
  });

  it("opens the China-hosted row onto the provider list, address, model and test, not onto someone else's key row", () => {
    setConfig({ ...fx.config, live: { configured: false, provider: "moss", voice: "", readTypedReplies: true, idleMinutes: 5 } });
    page();
    flushSync(() => section("voice").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    const domestic = row("liveDomestic")!;
    expect(domestic.querySelector("[data-live-provider]")!.getAttribute("data-live-provider")).toBe("moss");
    const select = domestic.querySelector<HTMLSelectElement>("select")!;
    expect([...select.options].map((option) => option.value)).toEqual([
      "openai", "azure", "mengbot", "moss", "dashscope", "zhipu", "minimax", "volcengine", "xfyun",
    ]);
    expect(select.value).toBe("moss");
    expect(domestic.querySelector('[data-live-test]')).not.toBeNull();
    // The Live key row no longer carries the provider list; it asks only for the key the chosen provider needs.
    expect(row("liveKey")!.querySelector("select")).toBeNull();
  });

  it("saves the China-hosted provider picked from that row", async () => {
    setConfig({ ...fx.config, live: { configured: false, provider: "openai", voice: "", readTypedReplies: true, idleMinutes: 5 } });
    fx.api.mockImplementation(async (path: string) => path === "/api/live/settings"
      ? { live: { ...(fx.config.live as Record<string, unknown>), provider: "moss" } }
      : {});
    page();
    flushSync(() => section("voice").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    const select = row("liveDomestic")!.querySelector<HTMLSelectElement>("select")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "moss");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(fx.api).toHaveBeenCalledWith("/api/live/settings", expect.objectContaining({ method: "PATCH" })));
    const saved = fx.api.mock.calls.find(([path]) => path === "/api/live/settings")!;
    expect(JSON.parse(saved[1].body)).toEqual({ provider: "moss" });
  });

  it("with Azure chosen, the Live key row asks for an Azure key: required, no OpenAI wording, and no row saying Live uses the OpenAI key", () => {
    const live = { configured: false, voice: "", readTypedReplies: true, idleMinutes: 5 };
    setConfig({ ...fx.config, live: { ...live, provider: "azure", azureEndpoint: "https://my-res.openai.azure.com" } });
    page();
    const azure = row("liveKey")!;
    expect(azure.textContent).toContain("Azure OpenAI key for Live calls");
    expect(azure.textContent).toContain("Required");
    expect(azure.textContent).not.toContain("Optional");
    expect(azure.textContent).not.toContain("Separate key");
    expect(azure.textContent).not.toContain("instead of your OpenAI key");
    expect([...azure.querySelectorAll("input")].map((input) => input.placeholder)).not.toContain("sk-…");
    expect(azure.querySelector<HTMLAnchorElement>('a[href*="platform.openai.com"]')).toBeNull();
    expect(row("liveCalls")).toBeNull();

    setConfig({ ...fx.config, live });
    page();
    const openAi = row("liveKey")!;
    expect(openAi.textContent).toContain("Optional");
    expect([...openAi.querySelectorAll("input")].map((input) => input.placeholder)).toContain("sk-…");
    expect(row("liveCalls")).not.toBeNull();
  });

  it("puts a China-hosted realtime voice row first in Voice and calls", () => {
    page();
    flushSync(() => section("voice").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    expect([...section("voice").querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow)[0])
      .toBe("liveDomestic");
    expect(row("liveDomestic")!.textContent).toContain("China-hosted realtime voice");
  });

  it("opens a section that holds a saved key, and counts what is connected", () => {
    setConfig({ ...fx.config, box: { configured: true, last4: "c3d4" } });
    page();
    expect(expanded("computers")).toBe("true");
    expect(section("computers").textContent).toContain("1 connected");
  });

  it("filters rows live by name, purpose and section, and says so when nothing matches", () => {
    page();
    const search = host.querySelector<HTMLInputElement>("[data-keys-search]")!;
    type(search, "fish");
    expect(rowsShown()).toEqual(["fishAudio"]);
    type(search, "Computers and browser");
    expect(rowsShown()).toEqual(["mengbotCloud", "box", "vps", "bitwarden"]);
    type(search, "research");
    expect(rowsShown()).toEqual(["treg"]);
    type(search, "zzz");
    expect(rowsShown()).toEqual([]);
    expect(host.querySelector("[data-keys-empty]")!.textContent).toBe("No keys match “zzz”.");
  });

  it("lands the live-call notice's button on the OpenAI row in Voice and calls, focused and lit", async () => {
    render(() => createElement(LiveKeyNeeded, { key: "notice" }), () => createElement(KeysPage, { key: "page" }));
    expect(expanded("voice")).toBe("false");
    const button = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === "Open API keys")!;
    flushSync(() => button.click());
    expect(fx.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "ai" });
    const live = () => row("liveCalls")!.querySelector<HTMLInputElement>("[data-key-input]")!;
    await vi.waitFor(() => expect(document.activeElement).toBe(live()));
    expect(expanded("voice")).toBe("true");
    expect(row("liveCalls")!.hasAttribute("data-key-highlight")).toBe(true);
    expect(live().getAttribute("aria-label")).toBe("OpenAI API key");
    expect(row("liveCalls")!.textContent).toContain("Live calls use the same key as OpenAI's models");
  });

  it("clears a search that would hide the row a link asks for", async () => {
    page();
    type(host.querySelector<HTMLInputElement>("[data-keys-search]")!, "fish");
    flushSync(() => { openKeySettings("box"); });
    await vi.waitFor(() => expect(document.activeElement).toBe(row("box")!.querySelector("[data-key-input]")));
    expect(host.querySelector<HTMLInputElement>("[data-keys-search]")!.value).toBe("");
  });

  it("warns, and saves nothing, when a pasted key looks like another provider's", () => {
    aiPage();
    const input = row("openai")!.querySelector<HTMLInputElement>("[data-key-input]")!;
    paste(input, "  sk-ant-api03-abcdefghijklmnop\n");
    expect(row("openai")!.textContent).toContain("That looks like the Anthropic API key, not this one.");
    expect(input.value).toBe("sk-ant-api03-abcdefghijklmnop");
    // The one-vendor panel asks for its catalogue when it opens; a refused paste must still not save anything.
    expect(personCalls()).toEqual([]);
  });

  it("saves a pasted key, reads it back masked with a check, and keeps it in view when a later check rejects it", async () => {
    fx.api.mockImplementation(async (path: string) => path === "/api/config"
      ? { ...fx.config, openai: { configured: true, last4: "a1b2" } }
      : { ok: false, reason: "rejected" });
    aiPage();
    paste(row("openai")!.querySelector<HTMLInputElement>("[data-key-input]")!, "sk-proj-abcdefghijklmnopa1b2");
    await vi.waitFor(() => expect(row("openai")!.textContent).toContain("Didn't work: The provider rejected this key."));
    expect(personCalls().map(([path]) => path)).toEqual(["/api/config", "/api/keys/test"]);
    const savedBody = fx.api.mock.calls.find(([path]) => path === "/api/config")![1].body;
    expect(JSON.parse(savedBody)).toEqual({ openai: { key: "sk-proj-abcdefghijklmnopa1b2" } });
    const masked = row("openai")!.querySelector("[data-key-masked]")!;
    expect(masked.textContent).toContain("••••••••a1b2");
    expect(row("openai")!.querySelector("[data-key-input]")).toBeNull();
    expect(row("openai")!.querySelector("[data-key-replace]")).not.toBeNull();
  });

  it("keeps a saved key to the mask, with the eye that asks the Cloud password before showing it", async () => {
    setConfig({ ...fx.config, xai: { configured: true, last4: "wxyz" } });
    aiPage();
    const keyRow = row("xai")!;
    expect(keyRow.querySelector("[data-key-masked]")!.textContent).toContain("••••••••wxyz");
    expect(keyRow.querySelector("[data-key-input]")).toBeNull();
    const eye = keyRow.querySelector<HTMLButtonElement>("[data-key-reveal]")!;
    expect(eye).not.toBeNull();
    flushSync(() => eye.click());
    await vi.waitFor(() => expect(host.querySelector<HTMLElement>("[data-key-reveal-dialog]")?.dataset.keyRevealDialog).toBe("unsupported"));
    expect(host.querySelector("[data-key-reveal-note]")!.textContent).toContain("desktop app");
  });

  it("confirms a key the server checked on save as Connected", async () => {
    fx.api.mockImplementation(async () => ({ ...fx.config, box: { configured: true, last4: "c3d4" } }));
    setConfig({ ...fx.config });
    page();
    flushSync(() => section("computers").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    const input = row("box")!.querySelector<HTMLInputElement>("[data-key-input]")!;
    type(input, "boat_dummy_fixture_key_c3d4");
    flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await vi.waitFor(() => expect(row("box")!.querySelector("[data-key-masked]")?.textContent).toContain("••••••••c3d4"));
    expect(row("box")!.textContent).toContain("Connected");
    expect(fx.api).toHaveBeenCalledOnce();
  });
});

describe("the Cloud, the protocol and MCP", () => {
  const openSection = (id: string) => flushSync(() => section(id).querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());

  afterEach(() => {
    localStorage.clear();
    delete (window as unknown as { ogb?: unknown }).ogb;
  });

  it("puts MengBot Cloud first in Computers, with our address filled in, editable and openable", async () => {
    const openExternal = vi.fn(async () => true);
    (window as unknown as { ogb?: unknown }).ogb = { openExternal };
    page();
    openSection("computers");
    const cloud = row("mengbotCloud")!;
    const input = cloud.querySelector<HTMLInputElement>("[data-cloud-address]")!;
    expect(input.value).toBe("https://cloud.mengbot.com.cn");
    expect([...section("computers").querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow)[0])
      .toBe("mengbotCloud");

    type(input, "https://cloud.example.com/");
    flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(input.value).toBe("https://cloud.example.com");
    expect(localStorage.getItem("mengbot.cloudBase")).toBe("https://cloud.example.com");

    // Opening the address goes to the Cloud's account page: its root is the web shell, which has no server.
    flushSync(() => cloud.querySelector<HTMLButtonElement>("[data-cloud-open]")!.click());
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledWith("https://cloud.example.com/account"));
  });

  it("leads Apps and tools with MengBot and MCP side by side, and MCP opens the existing Apps panel at its MCP view", () => {
    page();
    openSection("apps");
    const top = host.querySelector<HTMLElement>("[data-keys-top]")!;
    expect([...top.querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow))
      .toEqual(["mengbotProtocol", "mcp"]);
    expect([...section("apps").querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow))
      .toEqual(["mengbotProtocol", "mcp", "composio", "treg", "postiz"]);
    flushSync(() => row("mcp")!.querySelector<HTMLButtonElement>("[data-key-open-plugins]")!.click());
    expect(fx.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
  });

  it("fills the same Cloud address from the MengBot protocol row", () => {
    page();
    openSection("apps");
    const protocol = row("mengbotProtocol")!.querySelector<HTMLInputElement>("[data-cloud-address]")!;
    expect(protocol.value).toBe("https://cloud.mengbot.com.cn");
    type(protocol, "https://cloud.example.com");
    flushSync(() => protocol.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(localStorage.getItem("mengbot.cloudBase")).toBe("https://cloud.example.com");
  });
});

describe("the Helpers section's China-hosted presets", () => {
  const openSection = (id: string) => flushSync(() => section(id).querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  const pictureRows = () => [...section("pictures").querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow);

  it("configures judgement and extraction right here, in one row, and keeps pictures in their own section", () => {
    page();
    openSection("decisions");
    // One row that is the whole configuration: the screen Settings used to have lives here now, next to its keys.
    expect([...section("decisions").querySelectorAll<HTMLElement>("[data-key-row]")].map((element) => element.dataset.keyRow))
      .toEqual(["deciderHelper"]);
    expect(section("decisions").querySelector('[data-testid="decider-provider"]')).not.toBeNull();
    expect(section("decisions").querySelector('input[type="password"]')).not.toBeNull();
    expect(section("decisions").querySelector("[data-keys-category]")).toBeNull();
    openSection("pictures");
    expect(pictureRows()).toEqual(["wanxImage", "siliconflowImage", "volcengineImage", "volcenginePlanImage", "imageOpenai", "videoModel", "imageCustom"]);
    expect(section("pictures").querySelector("[data-keys-category]")).toBeNull();
  });




  it("points every picture row at Settings → AI, and configures nothing on this page", () => {
    page();
    openSection("pictures");
    for (const id of ["wanxImage", "siliconflowImage", "volcengineImage", "volcenginePlanImage", "imageCustom"]) {
      expect(row(id)!.textContent).toContain("Settings → AI → Image models");
      expect(row(id)!.querySelector("[data-key-open]")).not.toBeNull();
      expect(row(id)!.querySelector("input")).toBeNull();
    }
    // OpenAI's own picture key is a key, not a connection: it stays a row here.
    expect(row("imageOpenai")!.querySelector("input")).not.toBeNull();
  });

});

describe("the OpenAI-compatible server row", () => {
  it("offers the reply wait for the built-in server once its base URL is set, such as a local Ollama", () => {
    const waitFor = () => host.querySelector('select[aria-label="How long to wait for Other (OpenAI-compatible) to reply"]');
    fx.instances = [{ instanceId: "openaiCompat", driverKind: "openai-compat", displayName: "Other (OpenAI-compatible)", snapshot: { state: "available" } }];
    // The manual OpenAI-compatible key now lives with the AI providers, under "Other clients".
    aiPage();
    expect(waitFor()).toBeNull();
    flushSync(() => setConfig({ ...fx.config, openaiCompat: { url: "http://localhost:11434/v1" } }));
    expect(row("openaiCompat")).not.toBeNull();
    expect(waitFor()).not.toBeNull();
    flushSync(() => setConfig({ ...fx.config, openaiCompat: { url: "" } }));
    expect(waitFor()).toBeNull();
  });
});

describe("Boat's credit offer on the Boat card", () => {
  const offer = () => row("box")!.querySelector<HTMLElement>("[data-boat-offer]");
  const buttons = () => [...offer()!.querySelectorAll<HTMLButtonElement>("button")];
  const openComputers = () => flushSync(() => section("computers").querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  afterEach(() => {
    BOAT_OFFER.until = null;
    applyBrand({ brand: DEFAULT_BRAND, source: "default", file: "" });
    delete (window as unknown as { ogb?: unknown }).ogb;
    vi.unstubAllGlobals();
  });

  it("is always on the Boat card while the offer runs: with no key, a saved key, one a Cloud plan includes, and after its popup closed", () => {
    page(); openComputers();
    for (const box of [{ configured: false }, { configured: true, last4: "c3d4" }, { configured: false, included: true }]) {
      setConfig({ ...fx.config, box });
      expect(offer(), JSON.stringify(box)).not.toBeNull();
      expect(offer()!.closest("[hidden]")).toBeNull();
      const words = offer()!.textContent!;
      for (const text of ["Visit the MengBot website", "mengbot.com.cn has new feature notes, documentation and the community.", "Questions? Write to us any time."]) {
        expect(words).toContain(text);
      }
      expect(buttons().map((button) => button.textContent)).toEqual(["Open website", "Email us"]);
    }
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === BOAT_OFFER_NOTICE ? "1" : null), setItem: () => {}, removeItem: () => {} });
    page();
    expect(offer(), "closing the popup never takes it from Settings").not.toBeNull();
    type(host.querySelector<HTMLInputElement>("[data-keys-search]")!, "boat");
    expect(rowsShown()).toContain("box"); expect(offer()!.closest("[hidden]")).toBeNull();
  });

  it("Open website opens the official site and Email us drafts the message; both stay for a later visit and save nothing", async () => {
    const openExternal = vi.fn(async () => true);
    (window as unknown as { ogb?: unknown }).ogb = { openExternal };
    page(); openComputers();
    flushSync(() => buttons()[0]!.click());
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledWith(siteRoot()));
    flushSync(() => buttons()[1]!.click());
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledWith(boatClaimMailto()));
    await vi.waitFor(() => expect(track).toHaveBeenCalledWith("boat_offer", { action: "claim", place: "settings" }));
    expect(track).toHaveBeenCalledWith("boat_offer", { action: "get_boat", place: "settings" });
    expect(offer()).not.toBeNull();
    expect(fx.api).not.toHaveBeenCalled();
  });

  it("goes from its end date on, and on a branded build, while the Boat card stays", () => {
    BOAT_OFFER.until = Date.now() - 1;
    page();
    expect(row("box")).not.toBeNull(); expect(offer()).toBeNull();
    BOAT_OFFER.until = null;
    applyBrand({ brand: { name: "Acme Bots" }, source: "file", file: "brand.json" });
    page();
    expect(row("box")).not.toBeNull(); expect(offer()).toBeNull();
  });
});
