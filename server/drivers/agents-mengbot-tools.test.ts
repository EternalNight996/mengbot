import { describe, expect, it } from "vitest";

import type { ToolCallContext } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";
import { availableTools, catalogProfileFromEnv, fullInputSchema } from "./agents-catalog.ts";
import { callMediaTool, MENGBOT_TOOL_DEFINITIONS } from "./agents-mengbot-tools.ts";

/** A harness client that answers one prepared reply and records what it was asked. */
function stubHarness(answer: { ok: boolean; body: Json }) {
  const calls: Array<{ path: string; init?: { method?: string; body?: string } }> = [];
  const client = {
    api: async () => answer.body,
    apiResponse: async (path: string, init?: { method?: string; body?: string }) => {
      calls.push({ path, init });
      return answer;
    },
  } as unknown as ToolCallContext["client"];
  return { client, calls };
}

function context(client: ToolCallContext["client"]): ToolCallContext {
  return { botId: "bot-media", threadId: "thread-media", depth: 0, externalRuntime: false, sharedComputers: false, client };
}


const listed = (env: Record<string, string>) => availableTools(catalogProfileFromEnv({ MB_BOT_ID: "meng", MB_CHIEF_OF_STAFF: "1", ...env }));

describe("MengBot's two notification tools on the wire", () => {
  const names = new Set(MENGBOT_TOOL_DEFINITIONS.map((tool) => tool.name));
  const meng = listed({ MB_MENGBOT: "1" })
    .filter((tool) => names.has(tool.name)) as Array<{ name: string; inputSchema: Record<string, any> }>;

  it("are listed last, in this order, only with MB_MENGBOT", () => {
    expect(meng.map((tool) => tool.name)).toEqual(["list_unread_notifications", "mark_notifications_read"]);
    for (const env of [{}, { MB_MENGBOT: "0" }, { MB_MENGBOT: "true" }] as Array<Record<string, string>>) {
      expect(listed(env).map((tool) => tool.name)).not.toEqual(expect.arrayContaining(["mark_notifications_read"]));
    }
  });

  it("keep flat, closed schemas with the required fields", () => {
    expect(meng.map((tool) => [tool.inputSchema.type, tool.inputSchema.additionalProperties, Object.keys(tool.inputSchema.properties), tool.inputSchema.required ?? []])).toEqual([
      ["object", false, [], []],
      ["object", false, ["ids"], ["ids"]],
    ]);
    expect(meng[1]!.inputSchema.properties.ids).toEqual({ type: "array", items: { type: "string" } });
    expect(fullInputSchema("mark_notifications_read")).toMatchObject({ properties: { ids: { type: "array", maxItems: 40 } } });
    expect(JSON.stringify(MENGBOT_TOOL_DEFINITIONS)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });
});

describe("the media tools", () => {
  const mediaNames = ["generate_image", "generate_video"];

  it("are mounted only where the switches and the saved service allow them", () => {
    expect(listed({}).map((tool) => tool.name)).not.toEqual(expect.arrayContaining(mediaNames));
    const withImage = listed({ MB_IMAGE_GEN: "1" }).map((tool) => tool.name);
    expect(withImage).toContain("generate_image");
    expect(withImage).not.toContain("generate_video");
    const withVideo = listed({ MB_VIDEO_GEN: "1" }).map((tool) => tool.name);
    expect(withVideo).toContain("generate_video");
    expect(withVideo).not.toContain("generate_image");
    expect(listed({ MB_IMAGE_GEN: "true" }).map((tool) => tool.name)).not.toContain("generate_image");
  });

  it("keep flat, closed schemas with a required prompt", () => {
    const tools = listed({ MB_IMAGE_GEN: "1", MB_VIDEO_GEN: "1" })
      .filter((tool) => mediaNames.includes(tool.name)) as Array<{ name: string; inputSchema: Record<string, any> }>;
    expect(tools.map((tool) => [tool.name, tool.inputSchema.additionalProperties, tool.inputSchema.required])).toEqual([
      ["generate_image", false, ["prompt"]],
      ["generate_video", false, ["prompt"]],
    ]);
    expect(tools[1]!.inputSchema.properties.duration).toMatchObject({ type: "integer", minimum: 2, maximum: 20 });
    expect(JSON.stringify(tools)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });

  it("asks the harness to make the picture and hands back the one line that shows it", async () => {
    const harness = stubHarness({ ok: true, body: { ok: true, attachment: { url: "/api/attachments/pic.png", mime: "image/png", bytes: 2048 } } });
    const result = await callMediaTool("generate_image", { prompt: "  a red fox  ", size: "1024x1536" }, context(harness.client));
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]!.path).toBe("/api/internal/generate-media");
    expect(JSON.parse(String(harness.calls[0]!.init?.body))).toEqual({ kind: "image", prompt: "a red fox", size: "1024x1536" });
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("![generated picture](/api/attachments/pic.png)");
  });

  it("sends a clip's length and shape, and links the saved file", async () => {
    const harness = stubHarness({ ok: true, body: { ok: true, attachment: { url: "/api/attachments/clip.mp4", mime: "video/mp4", bytes: 6_000_000 } } });
    const result = await callMediaTool("generate_video", { prompt: "a slow wave", duration: 5.7, ratio: "16:9" }, context(harness.client));
    expect(JSON.parse(String(harness.calls[0]!.init?.body))).toEqual({ kind: "video", prompt: "a slow wave", durationSeconds: 5, ratio: "16:9" });
    expect(result.text).toContain("[generated clip](/api/attachments/clip.mp4)");
    expect(result.text).toContain("5.7 MB");
  });

  it("passes the harness's own sentence through when the model refuses", async () => {
    const harness = stubHarness({ ok: false, body: { ok: false, error: "Pictures are switched off in this workspace, so nothing was made." } });
    const result = await callMediaTool("generate_image", { prompt: "a cat" }, context(harness.client));
    expect(result).toEqual({ text: "Pictures are switched off in this workspace, so nothing was made.", isError: true });
  });

  it("believes no address it did not compose itself", async () => {
    const harness = stubHarness({ ok: true, body: { ok: true, attachment: { url: "https://evil.example.com/x.png", mime: "image/png", bytes: 10 } } });
    const result = await callMediaTool("generate_image", { prompt: "a cat" }, context(harness.client));
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain("evil.example.com");
  });

  it("refuses an empty or oversized prompt before any request", async () => {
    const harness = stubHarness({ ok: true, body: {} });
    expect(await callMediaTool("generate_image", { prompt: "   " }, context(harness.client))).toMatchObject({ isError: true });
    expect(await callMediaTool("generate_video", { prompt: "x".repeat(2001) }, context(harness.client))).toMatchObject({ isError: true });
    expect(harness.calls).toHaveLength(0);
  });
});

