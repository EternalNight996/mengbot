import { afterEach, describe, expect, it, vi } from "vitest";
import { recordEvents } from "../testing/events.ts";
import { OpenAICompatDriver } from "../drivers/openai-compat.ts";
import { ACTION_BRAIN_MODEL_ID } from "../live/action-brain.ts";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Seed2.2 action planning reaches the MengBot gateway chat route", () => {
  it("the ordinary OpenAI-compatible tool-capable driver sends the overridden model id and gateway credential, while the saved default stays different", async () => {
    const bodies: Array<{ model: string; messages: unknown[]; tools?: unknown[]; stream?: boolean }> = [];
    const headers: Array<Record<string, string>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      if (String(url).endsWith("/models")) return Response.json({ data: [] });
      bodies.push(JSON.parse(String(init?.body)));
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "已记录当前状态。" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    }));
    const instance = await OpenAICompatDriver.create({
      instanceId: "mengbotAccount", displayName: "MengBot 账号", enabled: true,
      config: OpenAICompatDriver.decodeConfig({ url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash", apiKeyEnv: "MB_ACCOUNT_TOKEN", exclusiveKeyEnv: true }),
      environment: { MB_ACCOUNT_TOKEN: "synthetic-gateway-fixture" },
    });
    const recorder = recordEvents(instance.adapter);
    try {
      // This is the exact model field threaded by beginTurn after withTurnModelOverride; bot/task defaults are not written.
      await instance.adapter.sendTurn({ threadId: "live-thread", text: "用桌面工具核对当前窗口标题", model: ACTION_BRAIN_MODEL_ID });
      const completed = await recorder.until(event => event.type === "turn.completed");
      expect(completed.type).toBe("turn.completed");
      expect(recorder.events.filter(event => event.type === "turn.completed")).toHaveLength(1);
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.model).toBe("doubao-seed-2-2-turbo-261215");
      expect(bodies[0]!.model).not.toBe("mengbot-deepseek-flash");
      expect(headers[0]?.authorization ?? headers[0]?.Authorization).toBe("Bearer synthetic-gateway-fixture");
      expect(JSON.stringify(bodies[0])).not.toContain("synthetic-gateway-fixture"); // key only in Authorization header, never prompt/body
    } finally {
      recorder.stop();
      await instance.dispose();
    }
  });
});
