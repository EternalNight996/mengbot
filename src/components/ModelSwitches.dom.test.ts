// @vitest-environment happy-dom
import { createElement, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";
import { MODEL_TYPES_CHANGED_EVENT } from "@/lib/model-types";

type ModelOption = InstanceInfo["models"]["options"][number];

const fx = vi.hoisted(() => ({
  instance: null as unknown as InstanceInfo,
  api: vi.fn(),
  dispatch: vi.fn(),
}));
let refreshHarness: (() => void) | null = null;

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({
      state: { ...actual.initialState, instances: [fx.instance] },
      dispatch: (action: { type?: string; instances?: InstanceInfo[] }) => {
        fx.dispatch(action);
        if (action.type === "instances" && Array.isArray(action.instances)) {
          const next = action.instances.find((entry) => entry.instanceId === fx.instance.instanceId);
          if (next) { fx.instance = next; refreshHarness?.(); }
        }
      },
      refreshModels: async () => {},
    }),
  };
});

const { ModelSwitches } = await import("./ModelSwitches");

function Harness() {
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  refreshHarness = () => refresh();
  return createElement(ModelSwitches, { instance: fx.instance });
}

let host: HTMLDivElement;
let root: Root;
const PROVIDER = "openai-compat-demo";

/** A self-configured endpoint that can run both chat and realtime models. */
function typedOption(id: string, patch: Partial<ModelOption> = {}): ModelOption {
  return { id, label: id, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true, ...patch };
}

function provider(options: ModelOption[], patch: Partial<InstanceInfo> = {}): InstanceInfo {
  return {
    instanceId: PROVIDER, driverKind: "openai-compat", displayName: "My Gateway", access: "api", enabled: true,
    snapshot: { state: "available", authenticated: true },
    models: { default: options[0]?.id ?? "", options }, ...patch,
  } as InstanceInfo;
}

function render(next: InstanceInfo) {
  fx.instance = next;
  flushSync(() => root.render(createElement(Harness)));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

const selectOf = (id: string) => host.querySelector<HTMLSelectElement>(`select[data-model-type="${id}"]`);
const addTypeSelect = () => host.querySelector<HTMLSelectElement>("select[data-model-add-type]");
const text = () => host.textContent ?? "";

function choose(select: HTMLSelectElement, value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function chooseAddType(value: string) {
  choose(addTypeSelect()!, value);
}

function typeModelId(value: string) {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Model ID"]')!;
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clickAdd() {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent === "Add")!;
  flushSync(() => button.click());
}

/** Every PATCH this render sent, parsed from its JSON body. */
function patches(): Array<Record<string, unknown>> {
  return fx.api.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "PATCH").map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>);
}

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.dispatch.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  refreshHarness = null;
});

afterEach(() => {
  flushSync(() => root.unmount());
  refreshHarness = null;
  host.remove();
});

describe("model type controls on self-configured models", () => {
  it("keeps an older server's rows working: no type metadata means no fake dropdown, badge or modelTypes field", async () => {
    const old = provider([
      { id: "gpt-4o", label: "GPT-4o" },
      { id: "manual-old", label: "manual-old", custom: true, unassociated: true },
    ]);
    fx.api.mockResolvedValueOnce({ instances: [old] });
    render(old);
    expect(host.querySelector("[data-model-row]")).not.toBeNull();
    expect(host.querySelector("[data-model-type]")).toBeNull();
    expect(host.querySelector("[data-model-type-readonly]")).toBeNull();
    expect(host.querySelector("[data-model-add-type]")).toBeNull();
    expect(host.querySelector("[data-model-type-hint]")).toBeNull();
    typeModelId("added-on-old-server");
    clickAdd();
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ extraModels: ["manual-old", "added-on-old-server"] });
    expect(patches()[0]).not.toHaveProperty("modelTypes");
  });

  it("shows a real dropdown only where the provider offers more than chat, and reads a chat-only row as a tag", () => {
    render(provider([
      typedOption("gpt-4o"),
      typedOption("gpt-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }),
      typedOption("chat-only", { availableTypes: ["chat"], }),
    ]));
    const chat = selectOf("gpt-4o")!;
    expect(chat).not.toBeNull();
    expect([...chat.options].map((option) => option.value)).toEqual(["auto", "chat", "realtime"]);
    expect([...chat.options].map((option) => option.textContent)).toEqual(["Auto · Chat", "Chat", "Realtime call"]);
    expect(chat.value).toBe("auto");
    expect(chat.closest("label")).toBeNull();
    expect(chat.getAttribute("aria-label")).toBe("Model type for gpt-4o");
    const realtime = selectOf("gpt-realtime")!;
    expect(realtime.value).toBe("realtime");
    expect([...realtime.options].map((option) => option.textContent)).toEqual(["Auto (adapter)", "Chat", "Realtime call"]);
    expect(selectOf("chat-only")).toBeNull();
    expect(host.querySelector('[data-model-type-readonly="chat-only"]')?.textContent).toBe("Chat");
    expect(text()).toContain("The model type decides which capability list uses this model.");
  });

  it("saves realtime immediately with every existing override and dispatches the returned instances", async () => {
    const before = provider([
      typedOption("gpt-4o"),
      typedOption("gpt-existing", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }),
    ]);
    const after = provider([
      typedOption("gpt-4o", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }),
      typedOption("gpt-existing", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }),
    ]);
    const request = deferred<{ instances: InstanceInfo[] }>();
    fx.api.mockReturnValueOnce(request.promise);
    const changed = vi.fn();
    window.addEventListener(MODEL_TYPES_CHANGED_EVENT, changed);
    try {
      render(before);
      const select = selectOf("gpt-4o")!;
      choose(select, "realtime");
    // Optimistic row value while the one PATCH is in flight; the control is disabled against a second change.
    expect(selectOf("gpt-4o")!.value).toBe("realtime");
    expect(selectOf("gpt-4o")!.disabled).toBe(true);
    expect(selectOf("gpt-existing")!.disabled).toBe(true);
    expect(patches()).toEqual([{ modelTypes: { "gpt-existing": "realtime", "gpt-4o": "realtime" } }]);
    choose(selectOf("gpt-4o")!, "chat");
    expect(patches()).toHaveLength(1);
    expect(fx.api).toHaveBeenCalledWith(`/api/instances/${PROVIDER}`, { method: "PATCH", body: JSON.stringify(patches()[0]) });
    flushSync(() => request.resolve({ instances: [after] }));
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({ type: "instances", instances: [after] }));
    await vi.waitFor(() => expect(selectOf("gpt-4o")!.disabled).toBe(false));
    expect(selectOf("gpt-4o")!.value).toBe("realtime");
    expect(selectOf("gpt-existing")!.value).toBe("realtime");
    expect(patches()).toHaveLength(1);
    expect(fx.dispatch).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(MODEL_TYPES_CHANGED_EVENT, changed);
    }
  });

  it("rolls the row back to the server value and shows that row's error when the save fails", async () => {
    render(provider([typedOption("gpt-4o")]));
    fx.api.mockRejectedValueOnce(new Error("Realtime is not available for this model"));
    choose(selectOf("gpt-4o")!, "realtime");
    expect(selectOf("gpt-4o")!.value).toBe("realtime");
    expect(selectOf("gpt-4o")!.disabled).toBe(true);
    await vi.waitFor(() => expect(host.querySelector('[data-model-type-error="gpt-4o"]')?.textContent).toBe("Realtime is not available for this model"));
    expect(selectOf("gpt-4o")!.value).toBe("auto");
    expect(selectOf("gpt-4o")!.disabled).toBe(false);
    expect(fx.dispatch).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Realtime is not available for this model");
  });

  it("clears an explicit override by sending null for that model, then shows the adapter's type again", async () => {
    const before = provider([typedOption("gpt-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" })]);
    const after = provider([typedOption("gpt-realtime")]);
    const request = deferred<{ instances: InstanceInfo[] }>();
    fx.api.mockReturnValueOnce(request.promise);
    render(before);
    choose(selectOf("gpt-realtime")!, "auto");
    expect(patches()).toEqual([{ modelTypes: { "gpt-realtime": null } }]);
    expect(selectOf("gpt-realtime")!.value).toBe("auto");
    flushSync(() => request.resolve({ instances: [after] }));
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({ type: "instances", instances: [after] }));
    await vi.waitFor(() => expect(selectOf("gpt-realtime")!.disabled).toBe(false));
    expect(selectOf("gpt-realtime")!.value).toBe("auto");
    expect([...selectOf("gpt-realtime")!.options].map((option) => option.textContent)).toEqual(["Auto · Chat", "Chat", "Realtime call"]);
  });

  it("adds a hand-typed model with its chosen type in the same PATCH and preserves existing declarations", async () => {
    const current = provider([
      typedOption("gpt-4o"),
      typedOption("gpt-existing", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }),
      { ...typedOption("manual-old"), custom: true, unassociated: true },
    ]);
    fx.api.mockResolvedValueOnce({ instances: [current] });
    render(current);
    expect(addTypeSelect()!.value).toBe("chat");
    chooseAddType("realtime");
    typeModelId("  gpt-new-realtime  ");
    clickAdd();
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({
      extraModels: ["manual-old", "gpt-new-realtime"],
      modelTypes: { "gpt-existing": "realtime", "gpt-new-realtime": "realtime" },
    });
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({ type: "instances", instances: [current] }));
    await vi.waitFor(() => expect(addTypeSelect()!.value).toBe("chat"));
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Model ID"]')!.value).toBe("");
  });

  it("adds as explicit chat by default, and writes no override when automatic is chosen", async () => {
    const current = provider([{ ...typedOption("manual-old"), custom: true, unassociated: true }]);
    fx.api.mockResolvedValue({ instances: [current] });
    render(current);
    typeModelId("gpt-chat-new");
    clickAdd();
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ extraModels: ["manual-old", "gpt-chat-new"], modelTypes: { "gpt-chat-new": "chat" } });
    await vi.waitFor(() => expect(host.querySelector<HTMLInputElement>('input[aria-label="Model ID"]')!.value).toBe(""));
    chooseAddType("auto");
    typeModelId("gpt-auto-new");
    clickAdd();
    await vi.waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual({ extraModels: ["manual-old", "gpt-auto-new"] });
    expect(patches()[1]).not.toHaveProperty("modelTypes");
  });

  it("does not offer the add-type dropdown or a realtime option when the provider only supports chat", () => {
    render(provider([typedOption("chat-only", { availableTypes: ["chat"] })]));
    expect(host.querySelector('[data-model-add-type]')).toBeNull();
    expect(host.querySelector("[data-model-type]")).toBeNull();
    expect(host.querySelector('[data-model-type-readonly="chat-only"]')?.textContent).toBe("Chat");
  });

  it("removes a hand-added model with extraModels only, letting the server drop its type (a removed id is not a valid modelTypes key)", async () => {
    const current = provider([{ ...typedOption("manual-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }), custom: true, unassociated: true }]);
    fx.api.mockResolvedValueOnce({ instances: [current] });
    render(current);
    const remove = [...host.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent === "Remove")!;
    flushSync(() => remove.click());
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ extraModels: [] });
    expect(patches()[0]).not.toHaveProperty("modelTypes");
  });

  it("keeps the server's refusal visible when removing or switching off would leave no chat-capable model", async () => {
    const current = provider([{ ...typedOption("manual-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }), custom: true, unassociated: true }]);
    fx.api.mockRejectedValueOnce(new Error("Keep at least one chat-capable model for this provider."));
    render(current);
    const remove = [...host.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent === "Remove")!;
    flushSync(() => remove.click());
    await vi.waitFor(() => expect(text()).toContain("Keep at least one chat-capable model for this provider."));
    expect(fx.dispatch).not.toHaveBeenCalled();
    expect(host.querySelector('[data-model-row="manual-realtime"]')).not.toBeNull();
    // With a chat model and a realtime model present, switching chat off passes the client guard and reaches the server.
    render(provider([
      { ...typedOption("manual-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared" }), custom: true, unassociated: true },
      typedOption("gpt-chat"),
    ]));
    fx.api.mockRejectedValueOnce(new Error("Keep at least one chat-capable model switched on for this provider."));
    const toggle = host.querySelector<HTMLButtonElement>('[data-model-switch="gpt-chat"]')!;
    flushSync(() => toggle.click());
    await vi.waitFor(() => expect(text()).toContain("Keep at least one chat-capable model switched on for this provider."));
    expect(patches()).toContainEqual({ disabledModels: ["gpt-chat"] });
    expect(fx.dispatch).not.toHaveBeenCalled();
  });

  it("warns instead of calling a stale realtime declaration on a chat-only provider a chat model", () => {
    render(provider([typedOption("stale-realtime", { modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat"], routable: false })]));
    const warning = host.querySelector<HTMLElement>('[data-model-type-unsupported="stale-realtime"]');
    expect(warning?.textContent).toBe("Realtime call · Not supported by this provider");
    expect(warning?.getAttribute("role")).toBe("status");
    expect(warning?.getAttribute("aria-label")).toBe("Realtime call · Not supported by this provider");
    expect(warning?.className).toContain("text-warning");
    expect(selectOf("stale-realtime")).toBeNull();
    expect(host.querySelector('[data-model-type-readonly="stale-realtime"]')).toBeNull();
    // The provider cannot run realtime, so neither the row nor the add form pretends it is a choice.
    expect(host.querySelector("[data-model-add-type]")).toBeNull();
    expect(host.querySelector('[data-model-row="stale-realtime"]')?.textContent).not.toContain("Chat");
  });

  it("warns when a declared type is not available or the effective type is not routable, while a normal chat-only row stays a chat tag", () => {
    render(provider([
      typedOption("declared-not-available", { modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat"], routable: true }),
      typedOption("not-routable", { modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: false }),
      typedOption("ordinary-chat", { typeSource: "adapter", availableTypes: ["chat"] }),
    ]));
    for (const id of ["declared-not-available", "not-routable"]) {
      expect(host.querySelector(`[data-model-type-unsupported="${id}"]`)?.textContent).toBe("Realtime call · Not supported by this provider");
      expect(selectOf(id)).toBeNull();
      expect(host.querySelector(`[data-model-type-readonly="${id}"]`)).toBeNull();
    }
    expect(host.querySelector('[data-model-type-unsupported="ordinary-chat"]')).toBeNull();
    expect(host.querySelector('[data-model-type-readonly="ordinary-chat"]')?.textContent).toBe("Chat");
    expect(selectOf("ordinary-chat")).toBeNull();
  });

  it("disables the type dropdown when its provider is switched off", () => {
    render(provider([typedOption("gpt-4o")], { enabled: false }));
    expect(selectOf("gpt-4o")!.disabled).toBe(true);
  });
});
