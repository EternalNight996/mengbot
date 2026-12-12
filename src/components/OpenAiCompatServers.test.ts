import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as store from "@/state/store";
import { BuiltInReplyWait, DOMESTIC_PRESETS, modelIds, OtherOpenAiCompatServers, LmStudioServer, lmStudioBaseUrl, presetHint } from "./OpenAiCompatServers";

const fixture = vi.hoisted(() => ({ counting: false, values: [] as unknown[], index: 0, api: vi.fn(), track: vi.fn() }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => {
      if (!fixture.counting) return react.useState(initial);
      const index = fixture.index++;
      if (!(index in fixture.values)) fixture.values[index] = initial;
      return [fixture.values[index], (next: unknown) => { fixture.values[index] = next; }];
    },
  };
});
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));
vi.mock("@/lib/analytics", () => ({ track: fixture.track }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("domestic vendor presets", () => {
  it("offers Tencent TokenHub with its documented model-list endpoint", () => {
    expect(DOMESTIC_PRESETS.find((preset) => preset.name === "腾讯 TokenHub（Tencent TokenHub）")).toMatchObject({
      url: "https://tokenhub.tencentmaas.com/v1",
      modelsUrl: "https://tokenhub.tencentmaas.com/v1/models",
    });
  });

  it("wires Token Plan as an opt-in personal subscription, never as a bot backend", () => {
    expect(DOMESTIC_PRESETS.find((preset) => preset.name.includes("Token Plan"))).toMatchObject({
      url: "https://tokenhub.tencentmaas.com/plan/v3",
      modelsUrl: "https://tokenhub.tencentmaas.com/plan/v3/models",
      plan: true,
    });
  });

  it("seeds only the three Volcengine Ark models the account has opened (2026-11-25)", () => {
    const ark = DOMESTIC_PRESETS.find((preset) => preset.url === "https://ark.cn-beijing.volces.com/api/v3");
    expect(ark?.models.split(",")).toEqual([
      "deepseek-v4-1-flash-261017",
      "deepseek-v4-1-flash-economy-261017",
      "deepseek-v4-1-flash-260910",
    ]);
    // Unopened chat models answer 404 ModelNotOpen, so they are only listed, never seeded.
    expect(ark?.alsoOffers?.split(",")).toEqual([
      "deepseek-v4-flash-ga-260731",
      "deepseek-v4-pro-ga-260813",
      "doubao-seed-2-1-pro-260915",
      "doubao-seed-2-1-turbo-260628",
      "doubao-smart-router-250928",
      "doubao-seedream-5-0-260128",
      "doubao-seedream-5-0-pro-260628",
      "doubao-seedream-5-0-flash-260915",
      "doubao-seedream-5-5-261028",
      "doubao-seedance-2-5-260628",
      "doubao-seedance-2-5-flash-261115",
    ]);
    // Pictures and clips are shown in the hint, never seeded as chat model choices.
    expect(ark?.models).not.toMatch(/seedream|seedance|smart-router/);
    expect(presetHint(ark!)).toContain("同账号另有：deepseek-v4-flash-ga-260731");
    // The vision model is labelled for what it is, and the smart router waits for a 200 probe: neither is selectable.
    expect(ark?.alsoOffersNote).toContain("视觉理解");
    expect(ark?.alsoOffersNote).toContain("doubao-smart-router-250928");
    expect(presetHint(ark!)).toContain("视觉理解");
    expect(ark?.pricingUrl).toBe("https://docs.volcengine.com/docs/ark/model-pricing?lang=zh");
    expect(ark?.verified).toBe("2026-11-25");
  });
});

const instance = (instanceId: string, displayName: string, extra: Record<string, unknown> = {}) => ({
  instanceId, driverKind: "openai-compat", displayName,
  snapshot: { state: "available" }, models: { default: "m", options: [] }, ...extra,
}) as unknown as store.InstanceInfo;

function render(instances: store.InstanceInfo[]) {
  vi.stubGlobal("window", {});
  vi.spyOn(store, "useStore").mockReturnValue({
    state: { ...store.initialState, instances },
    dispatch: vi.fn(),
    flushBotPatches: vi.fn(),
    refreshInstances: vi.fn(),
    refreshModels: vi.fn(),
  });
  return renderToStaticMarkup(createElement(OtherOpenAiCompatServers));
}

describe("other OpenAI-compatible servers", () => {
  it("lists only servers added here, by name and base URL", () => {
    const html = render([
      instance("openaiCompat", "Other (OpenAI-compatible)"),
      instance("openai", "OpenAI", { url: "https://api.openai.com/v1" }),
      instance("openai-compat-1", "Zhipu", { url: "https://open.bigmodel.cn/api/paas/v4" }),
    ]);
    expect(html).toContain("Zhipu");
    expect(html).toContain("https://open.bigmodel.cn/api/paas/v4");
    expect(html).toContain('aria-label="Remove Zhipu"');
    expect(html).not.toContain("api.openai.com");
    expect(html).not.toContain('aria-label="Remove OpenAI"');
  });

  it("says so when none are added", () => {
    const html = render([instance("openaiCompat", "Other (OpenAI-compatible)")]);
    expect(html).toContain("No other servers yet.");
  });

  it("reads model IDs separated by commas, CJK commas or spaces", () => {
    expect(modelIds("glm-4.6, glm-5，glm-4.6、qwen3 ")).toEqual(["glm-4.6", "glm-5", "qwen3"]);
    expect(modelIds("  ")).toEqual([]);
  });
});

describe("adding another OpenAI-compatible server", () => {
  const KEY = "sk-ZZtestSECRET0123456789";
  type Props = {
    children?: ReactNode; servers?: unknown; onClick?: () => void; "aria-label"?: string;
    onChange?: (event: { target: { value?: string; checked?: boolean } }) => void;
    disabled?: boolean; type?: string; checked?: boolean;
  };
  const nodes = (tree: ReactNode): Array<ReactElement<Props>> =>
    Children.toArray(tree).flatMap((child) => isValidElement<Props>(child) ? [child, ...nodes(child.props.children)] : []);
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  function form() {
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, instances: [] }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const added = nodes(OtherOpenAiCompatServers()).find((node) => node.props.servers !== undefined)!;
    fixture.counting = true;
    fixture.index = 0;
    try {
      return nodes((added.type as (props: Props) => ReactNode)(added.props));
    } finally {
      fixture.counting = false;
    }
  }
  async function add() {
    for (const [label, value] of [["Display name", "Ada's lab box"], ["Base URL", "https://ada.example.com/v1"], ["API key", KEY]] as const) {
      form().find((node) => node.props["aria-label"] === label)!.props.onChange!({ target: { value } });
    }
    form().find((node) => node.type === "button" && node.props.children && JSON.stringify(node.props.children).includes("Add server"))!.props.onClick!();
    await flush();
  }

  it.each([
    ["unverified", () => fixture.api.mockResolvedValueOnce({ instances: [] })],
    ["error", () => fixture.api.mockRejectedValueOnce(new store.ApiError(`unreachable https://ada.example.com/v1 ${KEY}`, 502, {}))],
  ])("reports one custom endpoint key save (%s), with no name, address or key", async (result, answer) => {
    fixture.values = [];
    fixture.track.mockReset();
    fixture.api.mockReset();
    answer();
    await add();
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/openai-compat", expect.objectContaining({ method: "POST" }));
    expect(fixture.track.mock.calls).toEqual([["api_key_saved", { provider: "custom_endpoint", via: "settings", result }]]);
    expect(JSON.stringify(fixture.track.mock.calls)).not.toMatch(/ada|example|ZZtest|SECRET/);
  });

  it("keeps the personal Token Plan off until its terms are acknowledged", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.api.mockResolvedValueOnce({ instances: [] });
    const button = (text: string) => form().find((node) => node.type === "button" && JSON.stringify(node.props.children ?? "").includes(text))!;
    const addButton = () => form().find((node) => node.type === "button" && JSON.stringify(node.props.children ?? "").includes("Add server"))!;
    button("腾讯 Token Plan").props.onClick!();
    expect(JSON.stringify(form().map((node) => node.props.children ?? ""))).toContain("personal subscription plan");
    expect(addButton().props.disabled).toBe(true);
    form().find((node) => node.props["aria-label"] === "API key")!.props.onChange!({ target: { value: KEY } });
    expect(addButton().props.disabled).toBe(true);
    form().find((node) => node.type === "input" && node.props.type === "checkbox")!.props.onChange!({ target: { checked: true } });
    expect(addButton().props.disabled).toBe(false);
    addButton().props.onClick!();
    await flush();
    expect(JSON.parse(fixture.api.mock.calls[0]![1].body)).toMatchObject({
      displayName: "腾讯 Token Plan 个人订阅（Tencent Token Plan）",
      url: "https://tokenhub.tencentmaas.com/plan/v3",
    });
  });

  it("fills in Google Gemini, so only the AI Studio key is left to paste", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.api.mockResolvedValueOnce({ instances: [] });
    const button = (text: string) => form().find((node) => node.type === "button" && JSON.stringify(node.props.children ?? "").includes(text))!;
    expect(JSON.stringify(form().map((node) => node.props.children ?? ""))).not.toContain("aistudio.google.com");
    button("Fill in Google Gemini").props.onClick!();
    expect(JSON.stringify(form().map((node) => node.props.children ?? ""))).toContain("aistudio.google.com/apikey");
    form().find((node) => node.props["aria-label"] === "API key")!.props.onChange!({ target: { value: "gemini-fixture" } });
    button("Add server").props.onClick!();
    await flush();
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/openai-compat", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fixture.api.mock.calls[0][1].body)).toEqual({ displayName: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "gemini-fixture" });
  });
});

describe("how long a server may take to reply", () => {
  type Props = { children?: ReactNode; servers?: unknown; value?: unknown; onChange?: (event: { target: { value: string } }) => void; onPick?: unknown; "aria-label"?: string };
  const nodes = (tree: ReactNode): Array<ReactElement<Props>> =>
    Children.toArray(tree).flatMap((child) => isValidElement<Props>(child) ? [child, ...nodes(child.props.children)] : []);
  const waitPicker = (tree: ReactNode) => {
    const picker = nodes(tree).find((node) => node.props.onPick !== undefined)!;
    return (picker.type as (props: Props) => ReactElement<Props>)(picker.props);
  };
  function waitSelect(replyWaitMinutes?: number) {
    vi.stubGlobal("window", {});
    const servers = [instance("openai-compat-1", "Ollama", { url: "http://127.0.0.1:11434/v1", ...(replyWaitMinutes ? { replyWaitMinutes } : {}) })];
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, instances: servers }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const added = nodes(OtherOpenAiCompatServers()).find((node) => node.props.servers !== undefined)!;
    fixture.counting = true;
    fixture.index = 0;
    try {
      return waitPicker((added.type as (props: Props) => ReactNode)(added.props));
    } finally {
      fixture.counting = false;
    }
  }

  function builtInSelect(url: string) {
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, config: { openaiCompat: { url } } as unknown as store.ConfigStatus, instances: [instance("openaiCompat", "Other (OpenAI-compatible)")] },
      dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    fixture.counting = true;
    fixture.index = 0;
    try {
      const tree = BuiltInReplyWait();
      return tree && waitPicker(tree);
    } finally {
      fixture.counting = false;
    }
  }

  it("saves the chosen minutes for that server, and Default clears them", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.api.mockResolvedValue({ instances: [] });
    const select = waitSelect();
    expect(select.props.value).toBe("");
    select.props.onChange!({ target: { value: "20" } });
    await Promise.resolve();
    expect(fixture.api).toHaveBeenLastCalledWith("/api/instances/openai-compat-1", { method: "PATCH", body: JSON.stringify({ replyWaitMinutes: 20 }) });
    fixture.values = [];
    waitSelect(20).props.onChange!({ target: { value: "" } });
    await Promise.resolve();
    expect(fixture.api).toHaveBeenLastCalledWith("/api/instances/openai-compat-1", { method: "PATCH", body: JSON.stringify({ replyWaitMinutes: null }) });
  });

  it("offers the same wait for the built-in server once its base URL is set, such as a local Ollama", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.api.mockResolvedValue({ instances: [] });
    const select = builtInSelect("http://localhost:11434/v1")!;
    expect(select.props["aria-label"]).toBe("How long to wait for Other (OpenAI-compatible) to reply");
    expect(JSON.stringify(select.props.children)).toContain("Wait 30 min");
    select.props.onChange!({ target: { value: "30" } });
    await Promise.resolve();
    expect(fixture.api).toHaveBeenLastCalledWith("/api/instances/openaiCompat", { method: "PATCH", body: JSON.stringify({ replyWaitMinutes: 30 }) });
    fixture.values = [];
    expect(builtInSelect("")).toBeNull();
  });

  it("shows a saved wait that is not one of the usual choices", () => {
    fixture.values = [];
    const html = JSON.stringify(waitSelect(45).props.children);
    expect(html).toContain("Wait 45 min");
  });
});

describe("LM Studio and Bionic setup", () => {
  type Props = { children?: ReactNode; onChange?: (event: { target: { value: string } }) => void; onClick?: () => void; "aria-label"?: string };
  const elementNodes = (tree: ReactNode): Array<ReactElement<Props>> =>
    Children.toArray(tree).flatMap((child) => isValidElement<Props>(child) ? [child, ...elementNodes(child.props.children)] : []);
  it("builds the loopback address from the port alone", () => {
    expect(lmStudioBaseUrl("1234")).toBe("http://127.0.0.1:1234/v1");
    expect(lmStudioBaseUrl(" 8080 ")).toBe("http://127.0.0.1:8080/v1");
    expect(lmStudioBaseUrl("0")).toBeNull();
    expect(lmStudioBaseUrl("65536")).toBeNull();
    expect(lmStudioBaseUrl("12a")).toBeNull();
  });

  it("asks only for the port and an optional token", () => {
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, instances: [] }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const html = renderToStaticMarkup(createElement(LmStudioServer));
    expect(html).toContain("LM Studio (Bionic)");
    expect(html).toContain("Bionic is the current LM Studio app");
    expect(html).toContain('aria-label="Port"');
    expect(html).toContain('aria-label="API token (optional)"');
    expect(html).toContain("http://127.0.0.1:1234/v1");
    expect(html).not.toContain("Display name");
    expect(html).not.toContain("Model IDs");
    expect(html).not.toContain('aria-label="Base URL"');
  });

  it("adds LM Studio with the placeholder key when the token is empty", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.track.mockReset();
    fixture.api.mockResolvedValueOnce({ instances: [] });
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, instances: [] }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const button = () => {
      fixture.counting = true;
      fixture.index = 0;
      try {
        return elementNodes(LmStudioServer()).find((node) => node.type === "button")!;
      } finally {
        fixture.counting = false;
      }
    };
    button().props.onClick!();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/openai-compat", {
      method: "POST",
      body: JSON.stringify({ displayName: "LM Studio", url: "http://127.0.0.1:1234/v1", key: "lm-studio", catalog: "lmstudio" }),
    });
    expect(JSON.stringify(fixture.track.mock.calls)).not.toContain("lm-studio");
  });

  it("sends a token the person typed", async () => {
    fixture.values = [];
    fixture.api.mockReset();
    fixture.api.mockResolvedValueOnce({ instances: [] });
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: { ...store.initialState, instances: [] }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const fields = () => {
      fixture.counting = true;
      fixture.index = 0;
      try {
        return elementNodes(LmStudioServer());
      } finally {
        fixture.counting = false;
      }
    };
    fields().find((node) => node.props["aria-label"] === "API token (optional)")!.props.onChange!({ target: { value: "studio-token" } });
    fields().find((node) => node.type === "button")!.props.onClick!();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const body = JSON.parse(String(fixture.api.mock.calls[0][1].body)) as { key: string };
    expect(body.key).toBe("studio-token");
  });

  it("stays quiet when that port is already added", () => {
    vi.stubGlobal("window", {});
    vi.spyOn(store, "useStore").mockReturnValue({
      state: {
        ...store.initialState,
        instances: [instance("openai-compat-1", "LM Studio", { url: "http://127.0.0.1:1234/v1" })],
      },
      dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(),
    });
    const html = renderToStaticMarkup(createElement(LmStudioServer));
    expect(html).toContain("This server is already added.");
    expect(html).toContain("disabled");
  });
});
