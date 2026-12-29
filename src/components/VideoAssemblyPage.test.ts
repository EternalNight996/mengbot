// @vitest-environment happy-dom
// The video assembly workbench UI: dark home replica, category filtering, honest phase-2 notices,
// external Doubao link, composer routing, recent tasks, and the three real tool panels driven by
// mocked API answers (success, measured progress, failures and generated-SRT reuse).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { videoArtifactUrl, type VideoJobView } from "../../shared/video-assembly.ts";

const api = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), get: vi.fn(), upload: vi.fn(), importPath: vi.fn(), fetchText: vi.fn(), openExternal: vi.fn(),
}));
const storeMock = vi.hoisted(() => ({ state: {}, dispatch: vi.fn() }));
const mcpState = vi.hoisted(() => ({ servers: null as Array<{ name: string; enabled: boolean }> | null, refresh: vi.fn() }));
const jianying = vi.hoisted(() => ({ connect: vi.fn(), probe: vi.fn() }));
const drafts = vi.hoisted(() => ({ fillEmpty: vi.fn(), clearIfEquals: vi.fn() }));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: storeMock.state, dispatch: storeMock.dispatch }),
  currentTaskBot: (bot: unknown) => bot,
}));
vi.mock("@/components/Composer", async () => {
  const { createElement } = await import("react");
  return {
    Composer: (props: { bot?: { id: string }; topSlot?: unknown; referenceChips?: unknown; referenceTokens?: readonly string[]; onSent?: () => void }) => createElement(
      "div", { "data-video-test-composer": "", "data-test-bot": props.bot?.id, "data-test-composer-tokens": JSON.stringify(props.referenceTokens ?? []) },
      props.topSlot as never,
      createElement("div", { "data-test-composer-references": "" }, props.referenceChips as never),
      createElement("button", { type: "button", "data-test-composer-send": "", onClick: () => props.onSent?.() }, "send"),
    ),
  };
});
vi.mock("@/lib/mcp-servers", () => ({
  useMcpServers: () => ({ servers: mcpState.servers, error: false, refresh: mcpState.refresh }),
}));
vi.mock("@/lib/jianying-mcp", () => ({
  JIANYING_SERVER_NAME: "jianying",
  jianyingStateFromServers: (servers: Array<{ name: string; enabled: boolean }> | null | undefined) => {
    if (!servers) return "unknown";
    const server = servers.find((candidate) => candidate.name === "jianying");
    return !server ? "missing" : server.enabled ? "enabled" : "disabled";
  },
  probeJianying: (...args: unknown[]) => jianying.probe(...args),
  connectJianying: (...args: unknown[]) => jianying.connect(...args),
}));
vi.mock("@/lib/drafts", () => ({
  fillEmptyComposerDraft: (...args: unknown[]) => drafts.fillEmpty(...args),
  clearComposerDraftIfEquals: (...args: unknown[]) => drafts.clearIfEquals(...args),
}));

vi.mock("@/lib/video-assembly-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/video-assembly-api")>();
  return { ...actual, listVideoJobs: api.list, createVideoJob: api.create, getVideoJob: api.get, uploadVideoMedia: api.upload, importLocalVideoPath: api.importPath, fetchVideoArtifactText: api.fetchText };
});
vi.mock("@/lib/app-links", () => ({ openExternalLink: api.openExternal }));

import { VideoAssemblyPage } from "./VideoAssemblyPage";
import { JIMENG_CANVAS_CLI_PROMPT, JIMENG_NOVEL_CLI_PROMPT, JIMENG_WORKBENCH_URL } from "./video-assembly/catalog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MEDIA_ID = "1".repeat(24);
const JOB_A = "a".repeat(24);
const JOB_B = "b".repeat(24);
const JOB_C = "c".repeat(24);
const MEDIA = { id: MEDIA_ID, name: "clip.mp4", ext: ".mp4", sizeBytes: 2048, createdAt: 1_700_000_000_000 };
const NOW = 1_700_000_100_000;

function artifact(jobId: string, key: string, name: string, mime: string, bytes: number) {
  return { key, name, mime, bytes, url: videoArtifactUrl(jobId, key) };
}

function job(overrides: Partial<VideoJobView> & Pick<VideoJobView, "id" | "kind">): VideoJobView {
  return {
    status: "succeeded", phase: "finalizing", progress: 100, createdAt: NOW, startedAt: NOW - 900, finishedAt: NOW - 100,
    mediaId: MEDIA_ID, sourceName: "clip.mp4", artifacts: [], ...overrides,
  } as VideoJobView;
}

const EXTRACT_JOB = job({ id: JOB_A, kind: "extract-subtitles", subtitleCueCount: 2, transcript: "第一段\n第二段", artifacts: [
  artifact(JOB_A, "audio", "audio-16k.wav", "audio/wav", 832078), artifact(JOB_A, "srt", "subtitles.srt", "application/x-subrip; charset=utf-8", 158),
] });
const SRT_TEXT = "1\n00:00:00,000 --> 00:00:06,000\n第一段\n\n2\n00:00:06,000 --> 00:00:12,000\n第二段\n";
const BOT_A = { id: "bot-a", name: "小梦", threadId: "thread-a", mcpServers: null as string[] | null } as never;
const BOT_B = { id: "bot-b", name: "小马", threadId: "thread-b", mcpServers: ["fetch"] as string[] | null } as never;

let hostEl: HTMLDivElement;
let root: Root;

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 24; i += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}
async function mount(bot: unknown = BOT_A): Promise<void> {
  await act(async () => { root.render(createElement(VideoAssemblyPage, { bot: bot as never })); });
  await flush();
}
const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = <T extends Element = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];
async function click(element: Element | null | undefined): Promise<void> {
  expect(element, "element under test exists").toBeTruthy();
  await act(async () => { element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  await flush();
}
async function setValue(element: Element | null | undefined, value: string, eventName: "input" | "change" = "input"): Promise<void> {
  expect(element, "field under test exists").toBeTruthy();
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  await act(async () => {
    setter!.call(element, value);
    element!.dispatchEvent(new Event(eventName, { bubbles: true }));
  });
  await flush();
}
async function submit(element: Element | null | undefined): Promise<void> {
  expect(element, "form under test exists").toBeTruthy();
  await act(async () => { element!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
}
async function importViaPath(): Promise<void> {
  api.importPath.mockResolvedValue(MEDIA);
  await setValue(q("[data-video-path-input]"), "/home/me/clip.mp4");
  await submit(q("[data-video-path-input]")?.closest("form"));
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue([]);
  api.openExternal.mockResolvedValue(undefined);
  api.get.mockReturnValue(new Promise(() => { /* never resolves: tests only assert the first server state */ }));
  mcpState.servers = null;
  mcpState.refresh.mockImplementation(async () => mcpState.servers);
  jianying.connect.mockReset();
  jianying.probe.mockReset();
  drafts.fillEmpty.mockReset();
  drafts.clearIfEquals.mockReset();
  storeMock.dispatch.mockReset();
  hostEl = document.body.appendChild(document.createElement("div"));
  root = createRoot(hostEl);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  hostEl.remove();
  vi.restoreAllMocks();
});

describe("video assembly home", () => {
  it("renders the dark workbench with five category tabs, the six recommended scene posters, six tools and five pro apps", async () => {
    await mount();
    expect(q("[data-video-assembly]")?.getAttribute("data-video-view")).toBe("home");
    expect(q("h1")?.textContent).toBe("Your video work, handled by MengBot");
    expect(qa("[data-video-category]").map((tab) => tab.getAttribute("data-video-category"))).toEqual(["recommended", "understand", "create", "optimize", "distribute"]);
    expect(q('[data-video-category="recommended"]')?.getAttribute("aria-selected")).toBe("true");
    expect(qa("[data-video-scene]").map((card) => card.getAttribute("data-video-scene"))).toEqual(["motion", "desensitize", "assemble", "upscale", "short-drama", "multilingual"]);
    expect(qa("[data-video-tool-card]").map((card) => card.getAttribute("data-video-tool-card"))).toEqual(["erase", "extract", "enhance", "burn", "understand", "background"]);
    expect(qa("[data-video-tool-badge]").map((badge) => badge.getAttribute("data-video-tool-badge"))).toEqual(["extract", "burn", "understand"]);
    expect(qa("[data-video-app]").map((card) => card.getAttribute("data-video-app"))).toEqual(["jianying", "jimeng-workbench", "canvas-cli", "novel-cli", "chatcut", "xiaoyunque"]);
    expect(q("[data-video-recent-empty]")?.textContent).toContain("No tasks yet");
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("filters scene cards by category tabs", async () => {
    await mount();
    await click(q('[data-video-category="create"]'));
    expect(q('[data-video-category="create"]')?.getAttribute("aria-selected")).toBe("true");
    expect(qa("[data-video-scene]").map((card) => card.getAttribute("data-video-scene"))).toEqual(["motion", "assemble", "short-drama"]);
    await click(q('[data-video-category="understand"]'));
    expect(qa("[data-video-scene]").map((card) => card.getAttribute("data-video-scene"))).toEqual(["storyboard", "qa"]);
    await click(q('[data-video-category="optimize"]'));
    expect(qa("[data-video-scene]").map((card) => card.getAttribute("data-video-scene"))).toEqual(["desensitize", "upscale", "multilingual"]);
    await click(q('[data-video-category="distribute"]'));
    expect(qa("[data-video-scene]").map((card) => card.getAttribute("data-video-scene"))).toEqual(["clips", "distribute"]);
    await click(q('[data-video-category="recommended"]'));
    expect(qa("[data-video-scene]")).toHaveLength(6);
  });

  it("explains phase 2 for cards that are not available and no longer shows MXAI or Doubao Work", async () => {
    await mount();
    await click(q('[data-video-scene="motion"]'));
    expect(q('[role="dialog"]')).not.toBeNull();
    expect(q('[role="dialog"]')?.textContent).toContain("Smart video motion graphics");
    expect(q('[role="dialog"]')?.textContent).toContain("arrives in phase 2");
    await click(q("[data-video-notice-ok]"));
    expect(q('[role="dialog"]')).toBeNull();

    await click(q('[data-video-tool-card="erase"]'));
    expect(q('[role="dialog"]')?.textContent).toContain("Subtitle remover");
    expect(q('[role="dialog"]')?.textContent).toContain("Phase 2 capability");
    await click(q("[data-video-notice-close]"));
    expect(q('[role="dialog"]')).toBeNull();

    await click(q('[data-video-app="jianying"]'));
    expect(q('[data-video-jianying-dialog]')?.textContent).toContain("Connect Jianying (Official MCP)");
    await click(q("[data-video-jianying-cancel]"));
    expect(q('[data-video-jianying-dialog]')).toBeNull();

    expect(q('[data-video-app="mxai"]')).toBeNull();
    expect(q('[data-video-app="doubao-work"]')).toBeNull();

    await click(q('[data-video-app="chatcut"]'));
    expect(q('[role="dialog"]')?.textContent).toContain("phase 2");
    await click(q("[data-video-notice-ok]"));

    await click(q('[data-video-app="xiaoyunque"]'));
    expect(q('[role="dialog"]')?.textContent).toContain("Xiaoyunque");
    await click(q("[data-video-notice-ok]"));

    expect(api.openExternal).not.toHaveBeenCalled();
    // No unavailable card started a job or imported anything.
    expect(api.create).not.toHaveBeenCalled();
    expect(api.upload).not.toHaveBeenCalled();
  });

  it("switches to the in-app Jimeng AI Workbench webview and returns home; plain browsers get an external-link fallback", async () => {
    await mount(BOT_A);
    const card = q('[data-video-app="jimeng-workbench"]');
    expect(card?.textContent).toContain("Jimeng AI Workbench");
    expect(card?.getAttribute("data-video-app-action")).toBe("embedded-web");
    expect(qa("[data-video-app]").map((item) => item.getAttribute("data-video-app"))[1]).toBe("jimeng-workbench");

    Object.defineProperty(window, "ogb", { configurable: true, value: { platform: "win32" } });
    try {
      await click(card);
      expect(q("[data-video-assembly]")?.getAttribute("data-video-view")).toBe("jimeng-web");
      expect(q("[data-jimeng-workbench-view]")).not.toBeNull();
      expect(q("[data-video-test-composer]")).toBeNull();
      const webview = q("webview[data-jimeng-webview]");
      expect(webview).not.toBeNull();
      expect(webview?.getAttribute("src")).toBe(JIMENG_WORKBENCH_URL);
      expect(webview?.getAttribute("partition")).toBe("persist:jimeng");
      expect(webview?.hasAttribute("allowpopups")).toBe(true);
      expect(storeMock.dispatch).not.toHaveBeenCalled();
      expect(api.openExternal).not.toHaveBeenCalled();

      await click(q("[data-jimeng-workbench-back]"));
      expect(q("[data-video-assembly]")?.getAttribute("data-video-view")).toBe("home");
      expect(q("[data-video-home]")).not.toBeNull();
      expect(q("[data-video-test-composer]")).not.toBeNull();
    } finally {
      delete (window as unknown as { ogb?: unknown }).ogb;
    }

    await click(q('[data-video-app="jimeng-workbench"]'));
    expect(q("[data-jimeng-webview-host]")).toBeNull();
    expect(q("[data-jimeng-web-fallback]")?.textContent).toContain("desktop app");
    await click(q("[data-jimeng-web-fallback-open]"));
    expect(api.openExternal).toHaveBeenCalledWith(JIMENG_WORKBENCH_URL);
    await click(q("[data-jimeng-workbench-back]"));
    expect(q("[data-video-assembly]")?.getAttribute("data-video-view")).toBe("home");
  });

  it("docks the selected sidebar bot's real composer and opens that bot's chat after a send", async () => {
    await mount(BOT_A);
    expect(q('[data-video-composer-bot="bot-a"]')?.textContent).toContain("小梦");
    expect(q('[data-video-test-composer]')?.getAttribute("data-test-bot")).toBe("bot-a");
    expect(q("[data-video-composer]")).toBeNull();
    await click(q("[data-test-composer-send]"));
    expect(storeMock.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "select", id: "bot-a" });

    await act(async () => { root.render(createElement(VideoAssemblyPage, { bot: BOT_B })); });
    await flush();
    expect(q('[data-video-composer-bot="bot-b"]')?.textContent).toContain("小马");
    expect(q('[data-video-test-composer]')?.getAttribute("data-test-bot")).toBe("bot-b");
  });

  it("connects the official Jianying MCP connector, stages an amber app reference and only enters the chat on send", async () => {
    mcpState.servers = [];
    await mount(BOT_B);
    await click(q('[data-video-app="jianying"]'));
    expect(q('[data-video-jianying-dialog]')?.textContent).toContain("Target Bot: 小马");
    jianying.connect.mockImplementation(async () => {
      mcpState.servers = [{ name: "jianying", enabled: true }];
      return { ok: true };
    });
    await click(q("[data-video-jianying-connect]"));
    expect(jianying.connect).toHaveBeenCalledTimes(1);
    expect(q('[data-video-jianying-dialog]')).toBeNull();
    expect(q('[data-video-notice]')?.textContent).toContain("Jianying is connected");
    expect(q('[data-video-app="jianying"]')?.getAttribute("data-video-app-state")).toBe("enabled");
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "bot-b", patch: { mcpServers: ["fetch", "jianying"] } });
    await click(q("[data-video-notice-ok]"));

    jianying.probe.mockResolvedValue({ ok: true });
    await click(q('[data-video-app="jianying"]'));
    expect(jianying.probe).toHaveBeenCalledTimes(1);
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-b:thread-b", "List my Jianying drafts");
    expect(q('[data-video-ref="jianying"]')?.getAttribute("data-video-ref-kind")).toBe("plugin");
    expect(q('[data-video-ref="jianying"]')?.className).toContain("text-[#fbbf24]");
    expect(q("[data-video-test-composer]")?.getAttribute("data-test-composer-tokens")).toBe('["#jianying"]');
    expect(storeMock.dispatch).not.toHaveBeenCalledWith({ type: "select", id: "bot-b" });

    // Clicking again keeps a single chip; removing it clears the untouched auto prompt.
    await click(q('[data-video-app="jianying"]'));
    expect(qa('[data-video-ref="jianying"]')).toHaveLength(1);
    await click(q('[data-video-ref-remove="jianying"]'));
    expect(drafts.clearIfEquals).toHaveBeenCalledWith("bot:bot-b:thread-b", "List my Jianying drafts");
    expect(q('[data-video-ref="jianying"]')).toBeNull();
    expect(q("[data-video-test-composer]")?.getAttribute("data-test-composer-tokens")).toBe("[]");

    // Re-stage it and send: now the workbench grants Jianying to the bot and switches to its chat.
    await click(q('[data-video-app="jianying"]'));
    await click(q("[data-test-composer-send]"));
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "bot-b", patch: { mcpServers: ["fetch", "jianying"] } });
    expect(storeMock.dispatch).toHaveBeenCalledWith({ type: "select", id: "bot-b" });
    expect(q('[data-video-ref="jianying"]')).toBeNull();
    expect(q("[data-video-test-composer]")?.getAttribute("data-test-composer-tokens")).toBe("[]");
  });

  it("shows the real Jianying error and does not enter the chat when a connected connector fails to probe", async () => {
    mcpState.servers = [{ name: "jianying", enabled: true }];
    jianying.probe.mockResolvedValue({ ok: false, error: "client_upgrade_required" });
    await mount(BOT_A);
    expect(q('[data-video-app="jianying"]')?.getAttribute("data-video-app-state")).toBe("enabled");
    await click(q('[data-video-app="jianying"]'));
    expect(q('[data-video-jianying-dialog]')).not.toBeNull();
    expect(q('[data-video-jianying-error]')?.textContent).toContain("client_upgrade_required");
    expect(drafts.fillEmpty).not.toHaveBeenCalled();
    expect(q('[data-video-ref="jianying"]')).toBeNull();
    expect(storeMock.dispatch).not.toHaveBeenCalled();
  });

  it("stages violet skill references for the two Jimeng CLI cards and sends their exact prompts only on send", async () => {
    await mount(BOT_A);
    await click(q('[data-video-app="canvas-cli"]'));
    expect(q('[data-video-app="canvas-cli"]')?.getAttribute("data-video-app-action")).toBe("skill");
    expect(q('[data-video-ref="canvas-cli"]')?.getAttribute("data-video-ref-kind")).toBe("skill");
    expect(q('[data-video-ref="canvas-cli"]')?.className).toContain("text-[#c4b5fd]");
    expect(drafts.fillEmpty).toHaveBeenCalledWith("bot:bot-a:thread-a", JIMENG_CANVAS_CLI_PROMPT);
    expect(JIMENG_CANVAS_CLI_PROMPT).toContain("Windows PowerShell: irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex");
    expect(storeMock.dispatch).not.toHaveBeenCalled();
    expect(api.openExternal).not.toHaveBeenCalled();

    await click(q('[data-video-app="novel-cli"]'));
    expect(q('[data-video-ref="novel-cli"]')?.getAttribute("data-video-ref-kind")).toBe("skill");
    expect(drafts.fillEmpty).toHaveBeenLastCalledWith("bot:bot-a:thread-a", JIMENG_NOVEL_CLI_PROMPT);
    expect(JIMENG_NOVEL_CLI_PROMPT).toContain("curl -s https://jimeng.jianying.com/novel-cli | bash");
    expect(qa("[data-video-ref]").map((chip) => chip.getAttribute("data-video-ref"))).toEqual(["canvas-cli", "novel-cli"]);
    // Skill cards carry their instructions in the prompt; no plugin keyword token is attached for them.
    expect(q("[data-video-test-composer]")?.getAttribute("data-test-composer-tokens")).toBe("[]");
    expect(storeMock.dispatch).not.toHaveBeenCalled();

    await click(q('[data-video-ref-remove="novel-cli"]'));
    expect(drafts.clearIfEquals).toHaveBeenCalledWith("bot:bot-a:thread-a", JIMENG_NOVEL_CLI_PROMPT);
    expect(qa("[data-video-ref]").map((chip) => chip.getAttribute("data-video-ref"))).toEqual(["canvas-cli"]);

    await click(q("[data-test-composer-send]"));
    expect(storeMock.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "select", id: "bot-a" });
    expect(qa("[data-video-ref]")).toHaveLength(0);
  });

  it("lists persisted recent tasks and reopens the matching tool with that task", async () => {
    api.list.mockResolvedValue([EXTRACT_JOB, job({ id: JOB_B, kind: "burn-subtitles", artifacts: [artifact(JOB_B, "mp4", "subtitled-video.mp4", "video/mp4", 100)] }), job({ id: JOB_C, kind: "understand", status: "failed", error: { code: "ffprobe_failed", message: "无法识别这个视频文件：它可能已损坏，或不是受支持的视频格式。" }, finishedAt: NOW, artifacts: [] })]);
    await mount();
    expect(qa("[data-video-recent-item]").map((item) => item.getAttribute("data-video-recent-item"))).toEqual([JOB_A, JOB_B, JOB_C]);
    await click(q('[data-video-recent-item="' + JOB_A + '"]'));
    expect(q("[data-video-tool-panel]")?.getAttribute("data-video-tool-panel")).toBe("extract");
    expect(q("[data-video-active-job]")?.getAttribute("data-video-active-job")).toBe(JOB_A);
    expect(q('[data-video-result="extract"]')).not.toBeNull();
    expect(q('[data-video-artifact="srt"]')?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_A + "/artifacts/srt?download=1");
    expect(api.get).toHaveBeenCalledWith(JOB_A);
  });

  it("reports a job-list failure with a retry that recovers", async () => {
    api.list.mockRejectedValueOnce(new Error("读取最近任务失败。"));
    await mount();
    expect(q("[data-video-recent-error]")?.textContent).toContain("读取最近任务失败。");
    api.list.mockResolvedValueOnce([EXTRACT_JOB]);
    await click(qa("[data-video-recent-error] button")[0]);
    expect(q("[data-video-recent-error]")).toBeNull();
    expect(qa("[data-video-recent-item]")).toHaveLength(1);
  });
});

describe("video tool panels", () => {
  it("uploads via the browser file picker, runs extraction, shows the server's measured progress, then the produced SRT result", async () => {
    await mount();
    await click(q('[data-video-tool-card="extract"]'));
    expect(q("[data-video-tool-panel]")?.getAttribute("data-video-tool-panel")).toBe("extract");
    expect(q("[data-video-job-empty]")).not.toBeNull();
    expect(q('[data-video-run="extract"]')).toHaveProperty("disabled", true);

    const file = new File(["fake-video"], "my clip.mp4", { type: "video/mp4" });
    api.upload.mockResolvedValue(MEDIA);
    const input = q<HTMLInputElement>("[data-video-file-input]")!;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect(api.upload).toHaveBeenCalledTimes(1);
    expect(api.upload.mock.calls[0]![0]).toBe(file);
    expect(q("[data-video-media-selected]")?.textContent).toContain("clip.mp4");
    expect(q("[data-video-media-selected]")?.textContent).toContain("2.0 KB");

    api.create.mockResolvedValue(job({ id: JOB_A, kind: "extract-subtitles", status: "running", phase: "transcribing", progress: 42, finishedAt: undefined as never, artifacts: [] }));
    await click(q('[data-video-run="extract"]'));
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ kind: "extract-subtitles", mediaId: MEDIA_ID });
    expect(q('[data-video-active-job="' + JOB_A + '"]')).not.toBeNull();
    const status = q("[data-video-job-status]");
    expect(status?.getAttribute("data-video-job-status")).toBe("running");
    expect(q('[data-video-job-progress="transcribing"]')?.textContent).toContain("Transcribing speech");
    expect(q("[data-video-job-percent]")?.getAttribute("data-video-job-percent")).toBe("42");
    expect(q('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("42");
    expect(q<HTMLElement>('[role="progressbar"] > div')?.style.width).toBe("42%");
    // The run button is disabled while a job is in flight, so duplicate jobs cannot be started.
    expect(q('[data-video-run="extract"]')).toHaveProperty("disabled", true);

    // A second mount whose create answer is already finished renders the downloadable result.
    await act(async () => { root.unmount(); });
    root = createRoot(hostEl);
    api.list.mockResolvedValue([EXTRACT_JOB]);
    await mount();
    await click(q('[data-video-recent-item="' + JOB_A + '"]'));
    const srt = q('[data-video-artifact="srt"]');
    expect(srt?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_A + "/artifacts/srt?download=1");
    expect(srt?.hasAttribute("download")).toBe(true);
    expect(q('[data-video-artifact="audio"]')?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_A + "/artifacts/audio?download=1");
    expect(q("[data-video-transcript]")?.textContent).toBe("第一段\n第二段");
    expect(q('[data-video-result="extract"]')?.textContent).toContain("2 cues");
  });

  it("imports a local path and explains an unconfigured speech service without pretending extraction succeeded", async () => {
    await mount();
    await click(q('[data-video-tool-card="extract"]'));
    await importViaPath();
    expect(api.importPath).toHaveBeenCalledWith("/home/me/clip.mp4");
    expect(q("[data-video-media-selected]")?.textContent).toContain("clip.mp4");

    const failedJob = job({ id: JOB_B, kind: "extract-subtitles", status: "failed", phase: "finalizing", progress: null, error: { code: "asr_not_configured", message: "语音转写还没有钥匙：设置 → 模型与提供方里填一把 DeepSeek API Key。" }, artifacts: [artifact(JOB_B, "audio", "audio-16k.wav", "audio/wav", 832078)] });
    api.create.mockResolvedValue(failedJob);
    await click(q('[data-video-run="extract"]'));
    expect(q('[data-video-job-status="failed"]')).not.toBeNull();
    const alert = q('[data-video-job-error="asr_not_configured"]');
    expect(alert?.textContent).toContain("Subtitle extraction did not finish");
    expect(alert?.textContent).toContain("设置 → 模型与提供方里填一把 DeepSeek API Key");
    expect(alert?.textContent).toContain("Error code: asr_not_configured");
    expect(q("[data-video-asr-hint]")?.textContent).toContain("Speech transcription is not configured");
    expect(q("[data-video-asr-hint]")?.textContent).toContain("Settings → Models & capabilities");
    expect(q('[data-video-artifact="audio"]')?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_B + "/artifacts/audio?download=1");
    expect(q('[data-video-artifact="srt"]')).toBeNull();
    expect(q("[data-video-transcript]")).toBeNull();
    expect(q('[data-video-result="extract"]')).toBeNull();
  });

  it("loads a generated SRT into the burn tool, validates pasted SRT client-side, then previews and downloads the exported MP4", async () => {
    api.list.mockResolvedValue([EXTRACT_JOB]);
    api.fetchText.mockResolvedValue(SRT_TEXT);
    await mount();
    await click(q('[data-video-tool-card="burn"]'));
    expect(q("[data-video-tool-panel]")?.getAttribute("data-video-tool-panel")).toBe("burn");
    await importViaPath();

    const select = q<HTMLSelectElement>("[data-video-srt-source]")!;
    expect([...select.options].map((option) => option.value)).toEqual(["", JOB_A]);
    await setValue(select, JOB_A, "change");
    expect(api.fetchText).toHaveBeenCalledExactlyOnceWith(JOB_A, "srt");
    expect(q<HTMLTextAreaElement>("[data-video-srt-text]")?.value).toBe(SRT_TEXT);

    // Invalid pasted SRT is refused before any work starts.
    await setValue(q("[data-video-srt-text]"), "这不是 SRT");
    await click(q('[data-video-run="burn"]'));
    expect(api.create).not.toHaveBeenCalled();
    expect(q("[data-video-action-error]")?.textContent).toContain("SRT");
    expect(q("[data-video-action-error]")?.textContent).toContain("不是合法的时间轴");

    await setValue(q("[data-video-srt-text]"), SRT_TEXT);
    await setValue(q("[data-video-font-size]"), "large", "change");
    await setValue(q("[data-video-position]"), "top", "change");
    expect(q("[data-video-action-error]")).toBeNull();
    const burnJob = job({ id: JOB_C, kind: "burn-subtitles", artifacts: [artifact(JOB_C, "mp4", "subtitled-video.mp4", "video/mp4", 472421)], subtitleCueCount: 2, options: { fontSize: "large", position: "top" } });
    api.create.mockResolvedValue(burnJob);
    await click(q('[data-video-run="burn"]'));
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ kind: "burn-subtitles", mediaId: MEDIA_ID, srt: SRT_TEXT, fontSize: "large", position: "top" });
    const preview = q<HTMLVideoElement>('[data-video-preview="mp4"]');
    expect(preview).not.toBeNull();
    expect(preview?.getAttribute("src")).toBe("/api/video-assembly/jobs/" + JOB_C + "/artifacts/mp4");
    expect(preview?.hasAttribute("controls")).toBe(true);
    const download = q('[data-video-artifact="mp4"]');
    expect(download?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_C + "/artifacts/mp4?download=1");
    expect(download?.textContent).toContain("Download subtitled MP4");
  });

  it("shows real media facts, sampled frames, transcript, prompt and copy action for video understanding", async () => {
    const prompt = "你是一名资深视频编导。\n- 时长：00:12（12.5 秒）\n【语音转写】\n这是真实转写";
    const understandJob = job({
      id: JOB_A, kind: "understand", subtitleCueCount: 1, transcript: "这是真实转写", prompt, asr: { status: "ok", chunks: 1 },
      info: { durationSec: 12.5, width: 1920, height: 1080, videoCodec: "h264", audioCodec: "aac", frameRate: 30, bitrate: 2_500_000, sizeBytes: 3_145_728, formatName: "mp4" },
      options: { frames: 2 },
      artifacts: [artifact(JOB_A, "frame-01", "frame-01.jpg", "image/jpeg", 16071), artifact(JOB_A, "frame-02", "frame-02.jpg", "image/jpeg", 16633), artifact(JOB_A, "srt", "subtitles.srt", "application/x-subrip; charset=utf-8", 70), artifact(JOB_A, "brief", "video-brief.md", "text/markdown; charset=utf-8", 1397)],
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await mount();
    await click(q('[data-video-tool-card="understand"]'));
    await importViaPath();
    api.create.mockResolvedValue(understandJob);
    await click(q('[data-video-run="understand"]'));
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ kind: "understand", mediaId: MEDIA_ID, frames: 6 });
    expect(q('[data-video-result="understand"]')).not.toBeNull();
    const facts = Object.fromEntries(qa("[data-video-info-item]").map((item) => [item.getAttribute("data-video-info-item"), item.textContent]));
    expect(facts.duration).toContain("00:12");
    expect(facts.duration).toContain("12.5");
    expect(facts.resolution).toContain("1920 × 1080");
    expect(facts.fps).toContain("30 fps");
    expect(facts.videoCodec).toContain("h264");
    expect(facts.audioCodec).toContain("aac");
    expect(facts.bitrate).toContain("2500 kbps");
    expect(facts.size).toContain("3.0 MB");
    expect(qa("[data-video-frame]")).toHaveLength(2);
    expect(q('[data-video-frame="1"]')?.getAttribute("src")).toBe("/api/video-assembly/jobs/" + JOB_A + "/artifacts/frame-01");
    expect(q('[data-video-frame="1"]')?.getAttribute("alt")).toContain("Frame 1");
    expect(q("[data-video-asr-status]")?.getAttribute("data-video-asr-status")).toBe("ok");
    expect(q("[data-video-transcript]")?.textContent).toBe("这是真实转写");
    expect(q("[data-video-prompt-text]")?.textContent).toBe(prompt);
    await click(q("[data-video-copy-prompt]"));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(prompt);
    expect(q("[data-video-copy-prompt]")?.textContent).toContain("Copied");
    expect(q('[data-video-artifact="brief"]')?.getAttribute("href")).toBe("/api/video-assembly/jobs/" + JOB_A + "/artifacts/brief?download=1");
    expect(q("[data-video-prompt]")?.textContent).toContain("does not call a chat model");
  });

  it("renders the honest not-configured speech note for video understanding without any fake transcript", async () => {
    const understandJob = job({
      id: JOB_B, kind: "understand", asr: { status: "not_configured", message: "语音转写还没有钥匙。" }, options: { frames: 4 },
      info: { durationSec: 5, width: 640, height: 360, videoCodec: "h264", audioCodec: null, frameRate: 25, bitrate: null, sizeBytes: 1000, formatName: "mp4" },
      prompt: "prompt without transcript",
      artifacts: [artifact(JOB_B, "frame-01", "frame-01.jpg", "image/jpeg", 100), artifact(JOB_B, "brief", "video-brief.md", "text/markdown; charset=utf-8", 50)],
    });
    await mount();
    await click(q('[data-video-tool-card="understand"]'));
    await importViaPath();
    api.create.mockResolvedValue(understandJob);
    await click(q('[data-video-run="understand"]'));
    expect(q("[data-video-asr-status]")?.getAttribute("data-video-asr-status")).toBe("not_configured");
    expect(q('[data-video-asr-note="not_configured"]')?.textContent).toContain("Speech transcription is not configured");
    expect(q("[data-video-transcript]")).toBeNull();
    const facts = Object.fromEntries(qa("[data-video-info-item]").map((item) => [item.getAttribute("data-video-info-item"), item.textContent]));
    expect(facts.audioCodec).toContain("None");
    expect(facts.bitrate).toContain("Unknown");
    expect(q("[data-video-prompt-text]")?.textContent).toBe("prompt without transcript");
  });

  it("surfaces API failures on submit without inventing a job, and restores the home on back", async () => {
    await mount();
    await click(q('[data-video-tool-card="understand"]'));
    await importViaPath();
    api.create.mockRejectedValue(new Error("本机服务暂时不可用。"));
    await click(q('[data-video-run="understand"]'));
    expect(q("[data-video-action-error]")?.textContent).toContain("本机服务暂时不可用。");
    expect(q("[data-video-job-empty]")).not.toBeNull();
    expect(q("[data-video-active-job]")).toBeNull();
    await click(q("[data-video-back]"));
    expect(q("[data-video-view]")?.getAttribute("data-video-view")).toBe("home");
  });
});
