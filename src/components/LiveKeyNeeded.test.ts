import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  dispatch: vi.fn(),
  dismiss: vi.fn(),
  cloudHome: false,
  live: undefined as Record<string, unknown> | undefined,
  takeover: false,
  aggregate: null as string | null,
}));
vi.mock("react", async (original) => ({ ...await original<typeof import("react")>(), useId: () => "live-key-title" }));
vi.mock("@/state/store", () => ({
  useStore: () => ({ state: { config: { cloudHome: f.cloudHome, live: f.live, ai: { takeover: f.takeover, assigned: {} } } }, dispatch: f.dispatch }),
  api: vi.fn(),
}));
vi.mock("@/lib/live-call-media", () => ({ dismissLiveNotice: f.dismiss }));
// The prompt itself cannot decide who answers — lib/live-call-owner does, and tests the rule directly.
vi.mock("@/lib/live-call-owner", () => ({ mengbotLiveModel: () => f.aggregate }));
import { LiveKeyNeeded } from "./LiveKeyNeeded";
import { finishKeyFocus, useKeyFocus } from "./keys/key-focus";

beforeEach(() => {
  vi.clearAllMocks();
  f.cloudHome = false;
  f.live = undefined;
  f.takeover = false;
  f.aggregate = null;
});

type Node = ReactElement<{ children?: ReactNode; onClick?: () => void }>;
const nodes = (value: ReactNode): Node[] => !isValidElement(value) ? [] : [value as Node, ...Children.toArray((value as Node).props.children).flatMap(nodes)];

it("says one plain thing, names OpenAI, and offers only the way to Settings → API keys", () => {
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  expect(html).toContain('<h2 id="live-key-title"');
  expect(html).toContain("Live calls use your own OpenAI key. Add it in Settings → API keys.");
  expect(html).toContain(">Open API keys</button>");
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toContain("The OpenAI key stays on your computer.");
  for (const gone of ["Pro", "plan", "<input", "$15"]) expect(html).not.toContain(gone);
  f.cloudHome = true;
  expect(renderToStaticMarkup(createElement(LiveKeyNeeded))).toContain("The OpenAI key stays in the Cloud.");
});

it("opens Settings at the OpenAI key in Voice and calls, and puts the prompt away", () => {
  const button = nodes(LiveKeyNeeded()).find((node) => node.type === "button");
  expect(button).toBeTruthy();
  button!.props.onClick!();
  // Every key lives behind the one AI page now, so that is the section the prompt opens.
  expect(f.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "toggleAppSettings", open: true, section: "ai" });
  let request: ReturnType<typeof useKeyFocus> = null;
  renderToStaticMarkup(createElement(() => { request = useKeyFocus(); return null; }));
  expect(request).toMatchObject({ id: "openai", row: "liveCalls" });
  finishKeyFocus(request!);
  expect(f.dismiss).toHaveBeenCalledOnce();
});

it("with Azure chosen, asks for the endpoint, deployment and resource key in place, and names Azure rather than OpenAI", () => {
  f.live = { configured: false, provider: "azure", azureEndpoint: "https://my-res.openai.azure.com", voice: "", readTypedReplies: true, idleMinutes: 5 };
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  expect(html).toContain("Live calls through Azure OpenAI need the resource endpoint");
  expect(html).toContain('value="https://my-res.openai.azure.com"');
  expect(html).toContain('placeholder="gpt-live-1"');
  expect(html).toContain('aria-label="Azure OpenAI key for Live calls"');
  expect(html).toContain("The Azure key stays on your computer.");
  expect(html).not.toContain("Open API keys");
  expect(html).not.toContain("OpenAI key stays");
});

it("under takeover with no aggregate call model, still asks for the key and says why", () => {
  f.takeover = true;
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  // The key a person saved is still the one a call uses, so the prompt stays; what changes is the truth
  // beside it: MengBot's aggregate has no usable call model, and the card says so instead of implying it has.
  expect(html).toContain("Live calls use your own OpenAI key. Add it in Settings → API keys.");
  expect(html).toContain(">Open API keys</button>");
  expect(html).toContain("data-live-no-aggregate");
  expect(html).toContain("No usable MengBot aggregate model");
  expect(html).not.toContain("data-live-call-model");
});

it("says nothing about the aggregate when takeover is off", () => {
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  expect(html).not.toContain("data-live-no-aggregate");
  expect(html).not.toContain("No usable MengBot aggregate model");
});

it("names the MengBot model that answers, and stops asking for a key at all", () => {
  f.aggregate = "hy-realtime-2.0";
  f.live = { configured: true, provider: "mengbot", liveModel: "hy-realtime-2.0", voice: "", readTypedReplies: true, idleMinutes: 5 };
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  expect(html).toContain("data-live-call-model");
  expect(html).toContain("hy-realtime-2.0");
  expect(html).toContain("MengBot aggregate");
  expect(html).toContain("Let MengBot handle every model");
  expect(html).not.toContain("Open API keys");
  expect(html).not.toContain("Live calls use your own OpenAI key");
  expect(html).not.toContain("The OpenAI key stays");
});

it("with Azure chosen and no endpoint yet, asks for the endpoint first: a key is tied to it", () => {
  f.live = { configured: false, provider: "azure", voice: "", readTypedReplies: true, idleMinutes: 5 };
  const html = renderToStaticMarkup(createElement(LiveKeyNeeded));
  expect(html).toContain('placeholder="https://my-resource.openai.azure.com"');
  expect(html).not.toContain('aria-label="Azure OpenAI key for Live calls"');
});
