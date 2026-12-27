import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  dismiss: vi.fn(),
  live: undefined as Record<string, unknown> | undefined,
  takeover: false,
  fixed: undefined as string | undefined,
  aggregate: null as string | null,
  ownCalls: false,
}));
vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useId: () => "live-key-title" }));
vi.mock("@/state/store", () => ({
  useStore: () => ({
    state: {
      config: {
        live: f.live,
        ai: { takeover: f.takeover, assigned: {}, caps: f.fixed ? { call: { mode: "fixed", modelId: f.fixed } } : {} },
      },
    },
    dispatch: vi.fn(),
  }),
}));
vi.mock("@/lib/live-call-media", () => ({ dismissLiveNotice: f.dismiss }));
vi.mock("@/lib/live-call-owner", () => ({
  mengbotLiveModel: () => f.aggregate,
  get OWN_CALL_MODELS_SUPPORTED() { return f.ownCalls; },
}));
import { LiveKeyNeeded } from "./LiveKeyNeeded";

beforeEach(() => {
  vi.clearAllMocks();
  f.live = undefined;
  f.takeover = false;
  f.fixed = undefined;
  f.aggregate = null;
  f.ownCalls = false;
});

it("does not name a pinned model while this build cannot dial an instance", () => {
  f.fixed = "own:mine/qwen3-omni-realtime";
  const markup = html();
  expect(markup).not.toContain("qwen3-omni-realtime");
});

const html = () => renderToStaticMarkup(createElement(LiveKeyNeeded));

it("names the capability and never asks for a key of its own", () => {
  const markup = html();
  expect(markup).toContain('<h2 id="live-key-title"');
  expect(markup).toContain("Calls");
  // The old panel's whole vocabulary is gone: no key prompt, no button, no provider picker, no disclosure.
  for (const gone of ["OpenAI key", "Open API keys", "Azure", "$0.05", "<input", "<button", "<select"]) {
    expect(markup, gone).not.toContain(gone);
  }
});

it("says why no model answers when takeover has no aggregate call model and nothing is pinned", () => {
  f.takeover = true;
  const markup = html();
  expect(markup).toContain("No usable MengBot aggregate model");
  expect(markup).not.toContain("Source:");
});

it("names the aggregate model once the relay is open", () => {
  f.takeover = true;
  f.aggregate = "mengbot-realtime";
  const markup = html();
  expect(markup).toContain("mengbot-realtime");
  expect(markup).toContain("MengBot aggregate");
});

it("names the model the person pinned to their own instance once this build can dial one", () => {
  f.ownCalls = true;
  f.fixed = "own:mine/qwen3-omni-realtime";
  const markup = html();
  expect(markup).toContain("qwen3-omni-realtime");
  expect(markup).toContain("Your own models");
  expect(markup).not.toContain("No usable MengBot aggregate model");
});

it("keeps a pinned MengBot aggregate call model labelled as MengBot aggregate, not as a self-configured model", () => {
  f.ownCalls = true;
  f.fixed = "mb:doubao-seed-realtime-1.0";
  const markup = html();
  expect(markup).toContain("doubao-seed-realtime-1.0");
  expect(markup).toContain("MengBot aggregate");
  expect(markup).not.toContain("Your own models");
  expect(markup).toContain("Pin one model");
});
