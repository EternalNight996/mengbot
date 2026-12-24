import { afterEach, describe, expect, it } from "vitest";

import {
  composeWorkbenchDraft,
  composeWorkbenchEnvelope,
  readWorkbenchEnvelope,
  resolveWorkbenchContext,
  SHORT_VIDEO_WORKBENCH_ID,
  stripWorkbenchEnvelope,
  workbenchSessionMeta,
} from "../../shared/workbench/index.ts";
import { DRAFT_MAX_CHARS, DRAFT_MAX_LINE_CHARS } from "./draft-limits";
import {
  isWorkbenchSessionActive,
  launchWorkbenchTask,
  officialWorkbenchRegistry,
  pickWorkbenchAssistant,
  hostAppVersion,
  setWorkbenchEnabled,
  workbenchEnvelopeCopy,
  workbenchLaunchFailureKey,
  workbenchStateStore,
  workbenchDraftId,
} from "./workbench-host";

const registry = () => officialWorkbenchRegistry("en");
const touchedIds = new Set<string>();

afterEach(() => {
  for (const id of touchedIds) setWorkbenchEnabled(id, true);
  touchedIds.clear();
});

describe("workbench host facts", () => {
  it("reports an app version from the build or package.json", () => {
    expect(hostAppVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("registers the official short-video workbench through the shared validation path", () => {
    const list = registry().list();
    expect(list.map((workbench) => workbench.id)).toContain(SHORT_VIDEO_WORKBENCH_ID);
    expect(list.every((workbench) => workbench.source.kind === "official")).toBe(true);
    expect(list[0].version).toBe("1.0.0");
    expect(list[0].capabilities).toEqual(["script.plan", "storyboard.plan", "voice.note", "image.generate", "video.generate"]);
    expect(list[0].tools).toEqual([
      "mcp:agents:send_voice_note",
      "mcp:agents:generate_image",
      "mcp:agents:generate_video",
    ]);
  });

  it("caches registries per locale and resolves an unknown id with an error", () => {
    expect(officialWorkbenchRegistry("en")).toBe(registry());
    expect(officialWorkbenchRegistry("zh")).not.toBe(registry());
    expect(registry().resolve("missing")).toEqual({ ok: false, error: 'Workbench "missing" is not installed on this host.' });
  });

  it("builds envelope copy with real localized strings for every key", () => {
    const copy = workbenchEnvelopeCopy();
    for (const value of Object.values(copy)) {
      expect(typeof value).toBe("string");
      expect(value.trim().length).toBeGreaterThan(0);
      expect(value).not.toMatch(/^workbench\./);
    }
  });
});

describe("launchWorkbenchTask", () => {
  it("seeds the chat draft with the workbench envelope and task prompt", () => {
    const result = launchWorkbenchTask({ existingDraft: "", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.workbench.id).toBe(SHORT_VIDEO_WORKBENCH_ID);
    expect(result.context.task?.id).toBe("script");
    expect(result.context.role?.id).toBe("director");
    expect(result.session).toEqual(workbenchSessionMeta(result.context));
    expect(result.session.workbenchId).toBe(SHORT_VIDEO_WORKBENCH_ID);
    expect(result.session.version).toBe(result.workbench.version);
    expect(result.session.taskId).toBe("script");
    expect(result.text).toContain("<!-- mengbot-workbench ");
    expect(result.text).toContain("<!-- /mengbot-workbench -->");
    expect(result.text).toContain(result.context.task!.prompt);
    const parsed = readWorkbenchEnvelope(result.text);
    expect(parsed?.meta).toEqual(result.session);
  });

  it("carries the task tool scope without widening it to the whole workbench", () => {
    const result = launchWorkbenchTask({ existingDraft: "", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "shot-image", enabled: true, registry: registry() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.session.taskId).toBe("shot-image");
    expect(result.context.tools).toEqual(["mcp:agents:generate_image"]);
    expect(readWorkbenchEnvelope(result.text)?.meta.tools).toEqual(["mcp:agents:generate_image"]);
  });

  it("keeps the user's own text below the new guidance", () => {
    const result = launchWorkbenchTask({ existingDraft: "  我的补充设定  ", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text.endsWith("我的补充设定")).toBe(true);
    expect(result.text).toContain(result.context.task!.prompt);
    expect(readWorkbenchEnvelope(result.text)?.rest.trim()).toBe(`${result.context.task!.prompt.trim()}\n\n我的补充设定`);
  });

  it("replaces an unchanged previous task prompt when another card is launched", () => {
    const first = launchWorkbenchTask({ existingDraft: "我的补充设定", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = launchWorkbenchTask({ existingDraft: first.text, workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "storyboard", enabled: true, registry: registry() });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.text).toContain(second.context.task!.prompt);
    expect(second.text).not.toContain(first.context.task!.prompt);
    expect(second.text.match(/<!-- mengbot-workbench /g)).toHaveLength(1);
    expect(second.text.endsWith("我的补充设定")).toBe(true);
    expect(second.session.taskId).toBe("storyboard");
  });

  it("keeps an edited old prompt as user text instead of discarding it", () => {
    const first = launchWorkbenchTask({ existingDraft: "", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const edited = `${first.text}，改成喜剧风格`;
    const second = launchWorkbenchTask({ existingDraft: edited, workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "storyboard", enabled: true, registry: registry() });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.text).toContain(second.context.task!.prompt);
    expect(second.text).toContain(`${first.context.task!.prompt}，改成喜剧风格`);
  });

  it("agrees with the shared composer helper for a plain draft", () => {
    const resolved = registry().resolve(SHORT_VIDEO_WORKBENCH_ID);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const context = resolveWorkbenchContext(resolved.workbench, { taskId: "storyboard" });
    expect(context.ok).toBe(true);
    if (!context.ok) return;
    const direct = composeWorkbenchDraft({
      existingDraft: "hello",
      envelope: composeWorkbenchEnvelope(context.context, workbenchEnvelopeCopy()),
      prompt: context.context.task!.prompt,
    });
    const viaHost = launchWorkbenchTask({ existingDraft: "hello", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "storyboard", enabled: true, registry: registry(), copy: workbenchEnvelopeCopy() });
    expect(viaHost.ok).toBe(true);
    if (viaHost.ok) expect(viaHost.text).toBe(direct);
  });

  it("refuses a disabled workbench", () => {
    const result = launchWorkbenchTask({ existingDraft: "", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: false, registry: registry() });
    expect(result).toEqual({ ok: false, reason: "disabled" });
  });

  it("refuses an unknown workbench as unavailable", () => {
    const result = launchWorkbenchTask({ existingDraft: "", workbenchId: "not-installed", taskId: "script", enabled: true, registry: registry() });
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });

  it("refuses an unknown task as failed", () => {
    const result = launchWorkbenchTask({ existingDraft: "", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "auto-edit", enabled: true, registry: registry() });
    expect(result).toEqual({ ok: false, reason: "failed" });
  });

  it("refuses a draft that would exceed the composer size ceiling", () => {
    const oversized = launchWorkbenchTask({ existingDraft: "x".repeat(DRAFT_MAX_CHARS + 1), workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(oversized).toEqual({ ok: false, reason: "draftTooLong" });
    const longLine = launchWorkbenchTask({ existingDraft: "y".repeat(DRAFT_MAX_LINE_CHARS + 1), workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(longLine).toEqual({ ok: false, reason: "draftTooLong" });
  });

  it("strips only the envelope and keeps the task prompt and user text", () => {
    const result = launchWorkbenchTask({ existingDraft: "user words", workbenchId: SHORT_VIDEO_WORKBENCH_ID, taskId: "script", enabled: true, registry: registry() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stripped = stripWorkbenchEnvelope(result.text);
    expect(stripped).not.toContain("mengbot-workbench");
    expect(stripped).toContain(result.context.task!.prompt);
    expect(stripped).toContain("user words");
  });
});

describe("workbench session helpers", () => {
  it("maps launch failures to localized message keys", () => {
    expect(workbenchLaunchFailureKey("disabled")).toBe("workbench.launch.disabled");
    expect(workbenchLaunchFailureKey("draftTooLong")).toBe("workbench.launch.draftTooLong");
    expect(workbenchLaunchFailureKey("noAssistant")).toBe("workbench.launch.noAssistant");
    expect(workbenchLaunchFailureKey("failed")).toBe("workbench.launch.failed");
    expect(workbenchLaunchFailureKey("unavailable")).toBe("workbench.launch.failed");
  });

  it("identifies the conversation a workbench session was launched into", () => {
    expect(isWorkbenchSessionActive({ botId: "b1", threadId: "t1" }, "b1", "t1")).toBe(true);
    expect(isWorkbenchSessionActive({ botId: "b1", threadId: "t1" }, "b1", "t2")).toBe(false);
    expect(isWorkbenchSessionActive(null, "b1", "t1")).toBe(false);
  });

  it("builds a stable composer draft id from bot and thread", () => {
    expect(workbenchDraftId("bot-1", "thread-9")).toBe("bot:bot-1:thread-9");
  });
});

describe("pickWorkbenchAssistant", () => {
  const bots = [
    { id: "a", threadId: "ta" },
    { id: "b", threadId: "tb" },
    { id: "c", threadId: "tc" },
  ];

  it("prefers the selected assistant when it can chat", () => {
    expect(pickWorkbenchAssistant(bots, {}, "b")?.id).toBe("b");
  });

  it("falls back to the first chattable assistant", () => {
    expect(pickWorkbenchAssistant(bots, {}, "missing")?.id).toBe("a");
  });

  it("skips deleted, moved, client-hosted and threadless assistants", () => {
    const blocked = [
      { id: "deleting", threadId: "t1" },
      { id: "moved", threadId: "t2", movedTo: { botId: "a" } },
      { id: "client", threadId: "t3", clientKind: "dshDesktop" },
      { id: "empty", threadId: "" },
      { id: "ok", threadId: "t4", clientKind: null },
    ];
    expect(pickWorkbenchAssistant(blocked, { deleting: true }, "client")?.id).toBe("ok");
  });

  it("returns undefined when no assistant can take a task", () => {
    expect(pickWorkbenchAssistant([], {}, "a")).toBeUndefined();
    expect(pickWorkbenchAssistant(bots, { a: true, b: true, c: true }, "a")).toBeUndefined();
  });
});

describe("workbench enabled state glue", () => {
  it("persists toggles through the shared store snapshot", () => {
    const id = "test-toggle-workbench";
    touchedIds.add(id);
    expect(workbenchStateStore().isEnabled(id)).toBe(true);
    setWorkbenchEnabled(id, false);
    expect(workbenchStateStore().isEnabled(id)).toBe(false);
    expect(workbenchStateStore().getSnapshot().enabled[id]).toBe(false);
    setWorkbenchEnabled(id, true);
    expect(workbenchStateStore().isEnabled(id)).toBe(true);
    touchedIds.delete(id);
  });
});
