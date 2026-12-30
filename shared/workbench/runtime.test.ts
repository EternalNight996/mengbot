import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WORKBENCH_ENVELOPE_COPY,
  WORKBENCH_TOOL_GENERATE_IMAGE,
  WORKBENCH_TOOL_GENERATE_VIDEO,
  WORKBENCH_TOOL_SEND_VOICE_NOTE,
  composeWorkbenchDraft,
  composeWorkbenchEnvelope,
  createMemoryStorage,
  createOfficialWorkbenchPackages,
  createOfficialWorkbenchRegistry,
  createWorkbenchRegistry,
  createWorkbenchStateStore,
  hasWorkbenchEnvelope,
  officialWorkbenchCopyKeys,
  previousWorkbenchPrompt,
  readWorkbenchEnvelope,
  resolveWorkbenchContext,
  SHORT_VIDEO_WORKBENCH_ID,
  stripWorkbenchEnvelope,
  workbenchHostFacts,
  type OfficialWorkbenchCopyKey,
  type WorkbenchEnvelopeCopy,
  type WorkbenchPackage,
  type WorkbenchStorageLike,
} from "./index.ts";

const facts = workbenchHostFacts("0.1.36");
const en = JSON.parse(readFileSync(new URL("../../src/locales/en.json", import.meta.url), "utf8")) as Record<string, string>;
const translateFromEn = (key: OfficialWorkbenchCopyKey): string => en[key] ?? key;
const englishRegistry = () => createOfficialWorkbenchRegistry(facts, translateFromEn);

function shortVideo(registry = englishRegistry()): WorkbenchPackage {
  const resolved = registry.resolve(SHORT_VIDEO_WORKBENCH_ID);
  if (!resolved.ok) throw new Error(resolved.error);
  return resolved.workbench;
}

describe("official workbench copy and registration", () => {
  it("defines every official copy key in the English locale pack", () => {
    const missing = officialWorkbenchCopyKeys().filter((key) => typeof en[key] !== "string" || !en[key]!.trim());
    expect(missing).toEqual([]);
  });

  it("registers the built-in short-video workbench through the validating registry", () => {
    const registry = englishRegistry();
    expect(registry.list()).toHaveLength(1);
    const workbench = shortVideo(registry);
    expect(workbench.id).toBe("official-short-video");
    expect(workbench.name).toBe(en["workbench.official.shortVideo.name"]);
    expect(workbench.source).toEqual({ kind: "official" });
    expect(workbench.host).toBe(">=0.1.36 <1.0.0");
    expect(workbench.tools).toEqual([WORKBENCH_TOOL_SEND_VOICE_NOTE, WORKBENCH_TOOL_GENERATE_IMAGE, WORKBENCH_TOOL_GENERATE_VIDEO]);
    const taskIds = workbench.home.quickGroups.flatMap((group) => group.tasks.map((task) => task.id));
    expect(taskIds).toEqual(["script", "storyboard", "voiceover", "shot-image", "shot-video"]);
  });

  it("declares only capabilities backed by real host tools, and never an automatic composition capability", () => {
    const workbench = shortVideo();
    expect(new Set(workbench.capabilities)).toEqual(new Set(facts.capabilities));
    for (const capability of workbench.capabilities) expect(capability).not.toMatch(/compose|render|edit|final|export|timeline/i);
    for (const tool of workbench.tools) expect(tool).not.toMatch(/compose|render|edit|final|export|timeline/i);
  });

  it("keeps planning tasks chat-only and media tasks on their single matching tool", () => {
    const workbench = shortVideo();
    const toolsByTask = Object.fromEntries(workbench.home.quickGroups.flatMap((group) => group.tasks.map((task) => [task.id, task.tools ?? workbench.tools])));
    expect(toolsByTask).toEqual({
      script: [],
      storyboard: [],
      voiceover: [WORKBENCH_TOOL_SEND_VOICE_NOTE],
      "shot-image": [WORKBENCH_TOOL_GENERATE_IMAGE],
      "shot-video": [WORKBENCH_TOOL_GENERATE_VIDEO],
    });
  });

  it("localizes official text through the injected translator", () => {
    const registry = createOfficialWorkbenchRegistry(facts, (key) => `[${key}]`);
    const workbench = shortVideo(registry);
    expect(workbench.name).toBe("[workbench.official.shortVideo.name]");
    expect(workbench.home.hero.title).toBe("[workbench.official.shortVideo.heroTitle]");
  });

  it("fails loudly when a bundled manifest is invalid for the host", () => {
    expect(() => createOfficialWorkbenchRegistry(workbenchHostFacts("0.1.0"), translateFromEn)).toThrow(/host/);
    expect(() => createOfficialWorkbenchRegistry(facts, () => "")).toThrow();
  });
});

describe("WorkbenchRegistry", () => {
  it("validates, rejects duplicates without replacing the original, and resolves by id", () => {
    const registry = createWorkbenchRegistry(facts);
    const raw = createOfficialWorkbenchPackages(translateFromEn)[0] as WorkbenchPackage;
    const first = registry.register(raw);
    expect(first.ok).toBe(true);
    const duplicate = registry.register({ ...raw, name: "Replacement" });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.issues[0]).toMatchObject({ path: "id", code: "duplicate" });
    expect(registry.has(SHORT_VIDEO_WORKBENCH_ID)).toBe(true);
    const resolved = registry.resolve(SHORT_VIDEO_WORKBENCH_ID);
    expect(resolved.ok && resolved.workbench.name).toBe(raw.name);
    expect(registry.list()).toHaveLength(1);
  });

  it("does not register invalid input and reports readable issues", () => {
    const registry = createWorkbenchRegistry(facts);
    const bad = registry.register({ ...(createOfficialWorkbenchPackages(translateFromEn)[0] as object), version: "1.0" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues).toContainEqual(expect.objectContaining({ path: "version", code: "format" }));
    expect(registry.list()).toEqual([]);
  });

  it("resolves unknown ids with an error", () => {
    const resolved = englishRegistry().resolve("not-installed");
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.error).toContain("not-installed");
  });
});

describe("workbench task context", () => {
  it("resolves task, role and effective tools from the manifest", () => {
    const workbench = shortVideo();
    const script = resolveWorkbenchContext(workbench, { taskId: "script" });
    expect(script.ok).toBe(true);
    if (script.ok) {
      expect(script.context.task?.id).toBe("script");
      expect(script.context.role?.id).toBe("director");
      expect(script.context.tools).toEqual([]);
    }
    const video = resolveWorkbenchContext(workbench, { taskId: "shot-video" });
    expect(video.ok && video.context.tools).toEqual([WORKBENCH_TOOL_GENERATE_VIDEO]);
    expect(video.ok && video.context.role?.id).toBe("director");
  });

  it("lets an explicit role override the task role and falls back to package tools without a task", () => {
    const workbench = shortVideo();
    const overridden = resolveWorkbenchContext(workbench, { taskId: "voiceover", roleId: "director" });
    expect(overridden.ok && overridden.context.role?.id).toBe("director");
    expect(overridden.ok && overridden.context.tools).toEqual([WORKBENCH_TOOL_SEND_VOICE_NOTE]);
    const bare = resolveWorkbenchContext(workbench);
    expect(bare.ok && bare.context.tools).toEqual(workbench.tools);
    expect(bare.ok && bare.context.role).toBeUndefined();
  });

  it("reports unknown tasks and roles", () => {
    const workbench = shortVideo();
    expect(resolveWorkbenchContext(workbench, { taskId: "compose-film" })).toEqual({ ok: false, error: expect.stringContaining("compose-film") });
    expect(resolveWorkbenchContext(workbench, { taskId: "script", roleId: "editor" })).toEqual({ ok: false, error: expect.stringContaining("editor") });
    // The same task id in another package is irrelevant; ids are looked up only inside the given workbench.
    expect(resolveWorkbenchContext(workbench, { taskId: "task-one" }).ok).toBe(false);
  });
});

describe("workbench chat envelope", () => {
  const contextFor = (taskId: string) => {
    const resolved = resolveWorkbenchContext(shortVideo(), { taskId });
    if (!resolved.ok) throw new Error(resolved.error);
    return resolved.context;
  };
  const taskOf = (taskId: string) => shortVideo().home.quickGroups.flatMap((group) => group.tasks).find((task) => task.id === taskId)!;

  it("writes a machine-readable header plus visible role, tool guidance and boundary lines", () => {
    const envelope = composeWorkbenchEnvelope(contextFor("shot-video"), DEFAULT_WORKBENCH_ENVELOPE_COPY);
    const lines = envelope.split("\n");
    expect(lines[0]).toMatch(/^<!-- mengbot-workbench \{.*\} -->$/);
    const parsed = readWorkbenchEnvelope(envelope);
    expect(parsed?.meta).toEqual({
      workbenchId: SHORT_VIDEO_WORKBENCH_ID,
      version: "1.0.0",
      roleId: "director",
      taskId: "shot-video",
      tools: [WORKBENCH_TOOL_GENERATE_VIDEO],
    });
    expect(envelope).toContain(shortVideo().name);
    expect(envelope).toContain(shortVideo().home.experts.find((expert) => expert.id === "director")!.instructions);
    expect(envelope).toContain("generate_video");
    expect(envelope).not.toContain("generate_image");
    expect(envelope).toContain("does not change engine permissions");
    expect(envelope.endsWith("<!-- /mengbot-workbench -->")).toBe(true);
    expect(parsed?.rest).toBe("");
  });

  it("says chat-only tasks request no tools and omits role lines when there is no role", () => {
    const script = composeWorkbenchEnvelope(contextFor("script"));
    expect(script).toContain(DEFAULT_WORKBENCH_ENVELOPE_COPY.noTools);
    expect(script).not.toContain(DEFAULT_WORKBENCH_ENVELOPE_COPY.tools.split("{tools}")[0]!);
    const bareResolved = resolveWorkbenchContext(shortVideo());
    expect(bareResolved.ok).toBe(true);
    if (bareResolved.ok) {
      // A bare package context keeps the package tools but has no role or task lines.
      const bare = composeWorkbenchEnvelope(bareResolved.context);
      expect(bare).not.toContain("Role guidance");
      expect(bare).not.toContain("· Task:");
    }
  });

  it("supports localized templates", () => {
    const copy: WorkbenchEnvelopeCopy = {
      title: "工作台：{workbench}{role}{task}",
      role: " · 角色：{role}",
      task: " · 任务：{task}",
      instructions: "角色指引：{instructions}",
      tools: "本任务可引导助手使用的工具：{tools}",
      noTools: "本任务无需助手工具，直接在对话里策划和写作。",
      boundary: "边界：仅引导本会话，不改变引擎权限。",
    };
    const envelope = composeWorkbenchEnvelope(contextFor("shot-video"), copy);
    expect(envelope).toContain("工作台：");
    expect(envelope).toContain("角色：");
    expect(envelope).toContain("本任务可引导助手使用的工具：generate_video");
    expect(readWorkbenchEnvelope(envelope)?.meta.tools).toEqual([WORKBENCH_TOOL_GENERATE_VIDEO]);
  });

  it("reads only a complete leading envelope and never strips ordinary text", () => {
    const envelope = composeWorkbenchEnvelope(contextFor("script"));
    expect(hasWorkbenchEnvelope(envelope)).toBe(true);
    expect(stripWorkbenchEnvelope(envelope)).toBe("");
    expect(stripWorkbenchEnvelope(`${envelope}\n\n我的草稿`)).toBe("我的草稿");
    expect(stripWorkbenchEnvelope(`${envelope}\r\n\r\nline`)).toBe("line");
    expect(hasWorkbenchEnvelope("普通文本\n" + envelope)).toBe(false);
    expect(stripWorkbenchEnvelope("普通文本\n" + envelope)).toBe("普通文本\n" + envelope);
    const withoutEnd = envelope.replace("<!-- /mengbot-workbench -->", "");
    expect(hasWorkbenchEnvelope(withoutEnd)).toBe(false);
    const badJson = envelope.replace(/\{.*\}/, "{not json}");
    expect(hasWorkbenchEnvelope(badJson)).toBe(false);
    const badShape = `${envelope.split("\n")[0]!.replace(/\{.*\}/, '{"workbenchId":1}')}\nbody\n<!-- /mengbot-workbench -->`;
    expect(hasWorkbenchEnvelope(badShape)).toBe(false);
    expect(stripWorkbenchEnvelope("")).toBe("");
  });

  it("replaces only its own old prompt and keeps user text below", () => {
    const script = taskOf("script");
    const storyboard = taskOf("storyboard");
    const envelopeA = composeWorkbenchEnvelope(contextFor("script"));
    const envelopeB = composeWorkbenchEnvelope(contextFor("storyboard"));

    const first = composeWorkbenchDraft({ existingDraft: "", envelope: envelopeA, prompt: script.prompt });
    expect(first).toBe(`${envelopeA}\n\n${script.prompt}`);

    const withUserText = composeWorkbenchDraft({ existingDraft: `${first}\n\n补充：面向新手`, envelope: envelopeB, prompt: storyboard.prompt, previousPrompt: script.prompt });
    expect(withUserText).toBe(`${envelopeB}\n\n${storyboard.prompt}\n\n补充：面向新手`);
    expect(withUserText).not.toContain(script.prompt);
    expect(readWorkbenchEnvelope(withUserText)?.meta.taskId).toBe("storyboard");
  });

  it("keeps a user-edited old prompt as their own text instead of deleting it", () => {
    const script = taskOf("script");
    const storyboard = taskOf("storyboard");
    const edited = `${composeWorkbenchEnvelope(contextFor("script"))}\n\n${script.prompt}\n请顺便标注预算`;
    const next = composeWorkbenchDraft({ existingDraft: edited, envelope: composeWorkbenchEnvelope(contextFor("storyboard")), prompt: storyboard.prompt, previousPrompt: script.prompt });
    expect(next).toContain(storyboard.prompt);
    expect(next).toContain(script.prompt);
    expect(next).toContain("请顺便标注预算");
  });

  it("keeps plain drafts below the launched prompt", () => {
    const script = taskOf("script");
    const next = composeWorkbenchDraft({ existingDraft: "  我原来的草稿  ", envelope: composeWorkbenchEnvelope(contextFor("script")), prompt: script.prompt });
    expect(next.endsWith(`${script.prompt}\n\n我原来的草稿`)).toBe(true);
  });

  it("remembers the previous task prompt for re-launches", () => {
    const script = taskOf("script");
    const draft = composeWorkbenchDraft({ existingDraft: "", envelope: composeWorkbenchEnvelope(contextFor("script")), prompt: script.prompt });
    expect(previousWorkbenchPrompt(draft, englishRegistry())).toBe(script.prompt);
    expect(previousWorkbenchPrompt("普通文本", englishRegistry())).toBeUndefined();
    expect(previousWorkbenchPrompt(draft, createWorkbenchRegistry(facts))).toBeUndefined();
  });
});

describe("workbench enabled-state store", () => {
  it("defaults to enabled and persists toggles across store instances (reload)", () => {
    const storage = createMemoryStorage();
    const first = createWorkbenchStateStore(storage);
    expect(first.isEnabled(SHORT_VIDEO_WORKBENCH_ID)).toBe(true);
    first.setEnabled(SHORT_VIDEO_WORKBENCH_ID, false);
    expect(first.isEnabled(SHORT_VIDEO_WORKBENCH_ID)).toBe(false);
    expect(JSON.parse(storage.getItem("mengbot-workbenches")!)).toEqual({ version: 1, enabled: { [SHORT_VIDEO_WORKBENCH_ID]: false } });

    const reloaded = createWorkbenchStateStore(storage);
    expect(reloaded.isEnabled(SHORT_VIDEO_WORKBENCH_ID)).toBe(false);
    expect(reloaded.isEnabled("another-workbench")).toBe(true);
    reloaded.setEnabled(SHORT_VIDEO_WORKBENCH_ID, true);
    expect(createWorkbenchStateStore(storage).isEnabled(SHORT_VIDEO_WORKBENCH_ID)).toBe(true);
  });

  it("keeps other stored ids when toggling one", () => {
    const storage = createMemoryStorage({
      "mengbot-workbenches": JSON.stringify({ version: 1, enabled: { "other-workbench": false, [SHORT_VIDEO_WORKBENCH_ID]: true } }),
    });
    const store = createWorkbenchStateStore(storage);
    store.setEnabled(SHORT_VIDEO_WORKBENCH_ID, false);
    const saved = JSON.parse(storage.getItem("mengbot-workbenches")!);
    expect(saved.enabled).toEqual({ "other-workbench": false, [SHORT_VIDEO_WORKBENCH_ID]: false });
  });

  it.each(["not json", "[]", '{"version":2,"enabled":{"a":false}}', '{"version":1,"enabled":[]}', ""])("recovers from corrupt data: %s", (raw) => {
    const storage = createMemoryStorage({ "mengbot-workbenches": raw });
    const store = createWorkbenchStateStore(storage);
    expect(store.isEnabled("a")).toBe(true);
    store.setEnabled("a", false);
    expect(createWorkbenchStateStore(storage).isEnabled("a")).toBe(false);
  });

  it("falls back to memory when storage is missing or throws", () => {
    const absent = createWorkbenchStateStore(undefined);
    absent.setEnabled("x", false);
    expect(absent.isEnabled("x")).toBe(false);

    const blocked: WorkbenchStorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const store = createWorkbenchStateStore(blocked);
    expect(store.isEnabled("x")).toBe(true);
    expect(() => store.setEnabled("x", false)).not.toThrow();
    expect(store.isEnabled("x")).toBe(false);
  });

  it("keeps in-memory toggles when a write fails", () => {
    const writes: string[] = [];
    const quota: WorkbenchStorageLike = {
      getItem: () => null,
      setItem: (_key, value) => {
        writes.push(value);
        throw new Error("quota exceeded");
      },
    };
    const store = createWorkbenchStateStore(quota);
    store.setEnabled("x", false);
    expect(store.isEnabled("x")).toBe(false);
    expect(writes).toHaveLength(1);
  });

  it("exposes a stable snapshot and notifies subscribers until unsubscribed", () => {
    const store = createWorkbenchStateStore(createMemoryStorage());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);
    store.setEnabled("x", false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).not.toBe(before);
    store.setEnabled("x", false);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.setEnabled("x", true);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
