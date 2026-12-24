import { describe, expect, it } from "vitest";

import { SHORT_VIDEO_WORKBENCH_ID } from "../../shared/workbench/index.ts";
import {
  officialWorkbenchRegistry,
  pickWorkbenchAssistant,
  hostAppVersion,
  workbenchDraftId,
} from "./workbench-host";

const registry = () => officialWorkbenchRegistry("en");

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

  it("the client module exposes no localStorage switch or draft-launch entry point", async () => {
    const module = await import("./workbench-host");
    for (const removed of ["workbenchStateStore", "setWorkbenchEnabled", "useWorkbenchEnabled", "launchWorkbenchTask", "workbenchEnvelopeCopy"]) {
      expect(module).not.toHaveProperty(removed);
    }
  });
});

describe("pickWorkbenchAssistant", () => {
  const bots = [
    { id: "moved", threadId: "t1", movedTo: { id: "elsewhere" } },
    { id: "client", threadId: "t2", clientKind: "desktop" },
    { id: "deleting", threadId: "t3" },
    { id: "usable-a", threadId: "t4" },
    { id: "usable-b", threadId: "t5" },
  ];

  it("prefers the selected assistant when it can still chat", () => {
    expect(pickWorkbenchAssistant(bots, { deleting: true }, "usable-b")?.id).toBe("usable-b");
  });

  it("falls back to the first usable assistant in list order", () => {
    expect(pickWorkbenchAssistant(bots, { deleting: true }, "client")?.id).toBe("usable-a");
    expect(pickWorkbenchAssistant(bots, { deleting: true }, "missing")?.id).toBe("usable-a");
    expect(pickWorkbenchAssistant([], {}, "missing")).toBeUndefined();
  });

  it("builds the composer draft key from the conversation ids", () => {
    expect(workbenchDraftId("bot-1", "thread-9")).toBe("bot:bot-1:thread-9");
  });
});
