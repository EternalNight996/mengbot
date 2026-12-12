// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/store";

const fx = vi.hoisted(() => ({
  config: null as ConfigStatus | null,
  api: vi.fn(),
  dispatch: vi.fn(),
  listeners: new Set<() => void>(),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => { fx.listeners.add(listener); return () => { fx.listeners.delete(listener); }; };
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({
      state: { ...actual.initialState, config: useSyncExternalStore(subscribe, () => fx.config) },
      dispatch: fx.dispatch,
    }),
  };
});

const { DecisionModelSettings } = await import("./DecisionModelSettings");

const LINGDT = { baseUrl: "https://maas-api.antdigital.com/v1/systemone", model: "lingdt-decision-1.1-27b" };
const WORKERS_AI = "Cloudflare Workers AI (free tier)";

let host: HTMLDivElement;
let root: Root;

function setConfig(next: ConfigStatus | null) {
  fx.config = next;
  for (const listener of Array.from(fx.listeners)) listener();
}

function config(patch: Partial<NonNullable<ConfigStatus["decider"]>> = {}): ConfigStatus {
  return { decider: { provider: "jev", configured: false, enabled: false, jobs: { roomRouting: true }, ...patch } } as ConfigStatus;
}

const render = () => flushSync(() => root.render(createElement(DecisionModelSettings)));
const byTestId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
const provider = () => byTestId<HTMLSelectElement>("decider-provider");
const keyInput = () => host.querySelector<HTMLInputElement>('input[type="password"]')!;
const options = () => [...provider().options].map((option) => option.value);

function type(input: HTMLInputElement, value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function choose(value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(provider(), value);
    provider().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const click = (element: HTMLElement) => flushSync(() => element.click());

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.dispatch.mockReset();
  fx.dispatch.mockImplementation((action: { type: string; config?: ConfigStatus }) => {
    if (action.type === "configStatus" && action.config) setConfig(action.config);
  });
  fx.config = config();
  delete (window as unknown as { ogb?: unknown }).ogb;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("DecisionModelSettings", () => {
  it("explains itself, then the switch, the key and what it decides", () => {
    render();
    for (const line of ["Small, fast models that sort and read things", "Use fast decisions and extraction", "What it decides", "Who answers in rooms"]) {
      expect(host.textContent, line).toContain(line);
    }
    expect(byTestId("helpers-status").textContent).toBe("Decisions: not set up · Extraction: not set up");
    expect(keyInput().getAttribute("aria-label")).toBe("Jev API key");
    expect((byTestId("decider-master") as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain("Save a key below to turn this on.");
  });

  it("says LingDT reads too when extraction runs on the decider's gateway", () => {
    setConfig({
      decider: { provider: "openrouter", model: LINGDT.model, configured: true, enabled: true, jobs: { roomRouting: true } },
      helpers: { own: { workersAi: false, jev: false }, extraction: { provider: "openrouter" } },
    } as ConfigStatus);
    render();
    expect(byTestId("helpers-status").textContent).toBe("Decisions: LingDT-Decision · Extraction: LingDT-Decision");
  });

  it("offers Jev, Cloudflare Workers AI and LingDT, and no custom gateway until one is configured", () => {
    render();
    expect(options()).toEqual(["jev", "workersai", "lingdt"]);
    expect(provider().value).toBe("jev");
    expect(host.textContent).not.toContain("Custom gateway");
  });

  it("choosing LingDT saves its address, model and chat API, and shows its own key card", async () => {
    fx.api.mockResolvedValue(config({ provider: "openrouter", model: LINGDT.model }));
    render();
    choose("lingdt");
    await vi.waitFor(() => expect(fx.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({
      decider: { provider: "openrouter", openrouterBaseUrl: LINGDT.baseUrl, openrouterModel: LINGDT.model, openrouterApi: "chat" },
    }) }));
    await vi.waitFor(() => expect(keyInput().getAttribute("aria-label")).toBe("LingDT-Decision"));
    expect(host.textContent).toContain("maas.antdigital.com");
    expect(host.textContent).not.toContain("Custom gateway");
  });

  it("choosing Cloudflare Workers AI saves nothing and shows its own card", () => {
    render();
    choose("workersai");
    expect(fx.api).not.toHaveBeenCalled();
    expect(provider().value).toBe("workersai");
    expect(byTestId("workers-ai-account")).toBeDefined();
    expect(byTestId("workers-ai-token")).toBeDefined();
    expect(host.textContent).toContain(WORKERS_AI);
  });

  it("saves a Jev key on the server path, shows Connected, and never renders the key back", async () => {
    fx.api.mockResolvedValue(config({ configured: true, enabled: true }));
    render();
    type(keyInput(), "tsk_fixture_secret");
    click(byTestId("decider-save"));
    await vi.waitFor(() => expect(fx.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ decider: { key: "tsk_fixture_secret" } }) }));
    await vi.waitFor(() => expect(host.textContent).toContain("Connected"));
    expect(host.textContent).not.toContain("tsk_fixture_secret");
    expect(keyInput().value).toBe("");
    expect((byTestId("decider-master") as HTMLButtonElement).disabled).toBe(false);
  });

  it("on the desktop the key goes to the credential store under the provider's own name", async () => {
    const setCredential = vi.fn(async () => config({ configured: true, enabled: true }));
    (window as unknown as { ogb?: unknown }).ogb = { setCredential };
    render();
    type(keyInput(), "jev_desktop_key");
    click(byTestId("decider-save"));
    await vi.waitFor(() => expect(setCredential).toHaveBeenCalledWith("jevApiKey", "jev_desktop_key"));
    expect(fx.api).not.toHaveBeenCalled();

    setConfig(config({ provider: "openrouter", model: LINGDT.model }));
    await vi.waitFor(() => expect(keyInput().getAttribute("aria-label")).toBe("LingDT-Decision"));
    type(keyInput(), "or_desktop_key");
    click(byTestId("decider-save"));
    await vi.waitFor(() => expect(setCredential).toHaveBeenLastCalledWith("openrouterDeciderKey", "or_desktop_key"));
  });

  it("the master switch and the job switch patch the config", async () => {
    fx.api.mockResolvedValue(config({ configured: true, enabled: true }));
    setConfig(config({ configured: true, enabled: true }));
    render();
    click(byTestId("decider-master"));
    await vi.waitFor(() => expect(fx.api).toHaveBeenLastCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ decider: { enabled: false } }) }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    fx.api.mockResolvedValue(config({ configured: true, enabled: true }));
    setConfig(config({ configured: true, enabled: true }));
    click(byTestId("decider-job-roomRouting"));
    await vi.waitFor(() => expect(fx.api).toHaveBeenLastCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ decider: { jobs: { roomRouting: false } } }) }));
  });

  it("Test shows how fast Jev answered, and Jev's own refusal sentence", async () => {
    setConfig(config({ configured: true, enabled: true }));
    render();
    fx.api.mockResolvedValueOnce({ ok: true, latencyMs: 342 });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(host.textContent).toContain("Jev answered in 342 ms."));
    expect(fx.api).toHaveBeenLastCalledWith("/api/decider/test", { method: "POST", body: "{}" });

    fx.api.mockResolvedValueOnce({ ok: false, reason: "rejected" });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(host.textContent).toContain("Jev rejected this key. Check it at typesafe.ai."));
  });

  it("with LingDT chosen, Test names LingDT and the gateway's own sentences", async () => {
    setConfig(config({ provider: "openrouter", model: LINGDT.model, configured: true, enabled: true }));
    render();
    fx.api.mockResolvedValueOnce({ ok: true, latencyMs: 2100 });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(host.textContent).toContain("LingDT-Decision answered in 2100 ms."));

    fx.api.mockResolvedValueOnce({ ok: false, reason: "rejected", status: 401 });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(host.textContent).toContain("The gateway rejected this key. Check it in the provider's console."));

    fx.api.mockResolvedValueOnce({ ok: false, reason: "http_error", status: 405 });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(host.textContent).toContain("The gateway sent back an error (405). Try again in a moment."));
  });

  it("tests the key being typed instead of the saved one", async () => {
    setConfig(config({ configured: true, enabled: true }));
    render();
    type(keyInput(), "tsk_draft_key");
    fx.api.mockResolvedValueOnce({ ok: true, latencyMs: 12 });
    click(byTestId("decider-test"));
    await vi.waitFor(() => expect(fx.api).toHaveBeenLastCalledWith("/api/decider/test", { method: "POST", body: JSON.stringify({ key: "tsk_draft_key" }) }));
  });
});
