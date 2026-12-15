import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import { createAiModelRoutes, priceUnitLabel } from "./ai-models.ts";

describe("the word after a price", () => {
  it("names the unit the gateway declared, and falls back to 次", () => {
    expect(priceUnitLabel("image")).toBe("张");
    expect(priceUnitLabel("1k_chars")).toBe("千字");
    expect(priceUnitLabel("minute")).toBe("分钟");
    expect(priceUnitLabel("second")).toBe("秒");
    for (const other of ["call", "video", "", undefined, null, 3]) expect(priceUnitLabel(other), String(other)).toBe("次");
  });
});

describe("the model catalogue without a gateway credential", () => {
  const configPath = () => join(DATA_DIR, "config.json");
  const callModels = async () => {
    const route = createAiModelRoutes();
    let status = 0;
    let body: Record<string, unknown> | null = null;
    const headers: Record<string, string> = {};
    const ctx = {
      req: {} as never,
      res: { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      url: new URL("http://127.0.0.1/api/ai-models"),
      path: "/api/ai-models",
      method: "GET",
      auth: {} as never,
      json: ((_res: unknown, code: number, value: Record<string, unknown>) => { status = code; body = value; return Promise.resolve(); }) as never,
      readBody: (async () => "") as never,
    };
    await route(ctx);
    return { status, body: body as unknown as { origin: string; capabilities: { chat: Array<{ id: string; source?: string; connected?: boolean }>; image: unknown[]; video: unknown[]; call: unknown[]; voice: { tts: unknown[]; asr: unknown[] }; judge: unknown[] }; recent: unknown[] }, headers };
  };

  it("returns no aggregate offers or cache when signed out, but keeps the person's own chat instance", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: { driver: "openai-compat", displayName: "My own gateway", access: "api", enabled: true, config: { model: "my-own-chat" } },
        // The app-managed account instance is account data: even if still enabled it must not leak out.
        mengbotAccount: { driver: "openai-compat", displayName: "MengBot account", access: "api", enabled: true, config: { model: "account-chat" } },
        off: { driver: "openai-compat", displayName: "Disabled own", access: "api", enabled: false, config: { model: "disabled-chat" } },
      },
    }));
    try {
      const { status, body, headers } = await callModels();
      expect(status).toBe(200);
      expect(headers["cache-control"]).toBe("no-store");
      expect(body.origin).toBe("aggregate");
      expect(body.capabilities.chat).toEqual([{ id: "own:mine/my-own-chat", model: "my-own-chat", label: "My own gateway · my-own-chat", provider: "mine", operation: "chat", source: "own", connected: true }]);
      expect(body.capabilities.image).toEqual([]);
      expect(body.capabilities.video).toEqual([]);
      expect(body.capabilities.call).toEqual([]);
      expect(body.capabilities.voice).toEqual({ tts: [], asr: [] });
      expect(body.capabilities.judge).toEqual([]);
      expect(body.recent).toEqual([]);
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("mb:");
      expect(serialized).not.toContain("account-chat");
      expect(serialized).not.toContain("disabled-chat");
    } finally {
      rmSync(configPath(), { force: true });
    }
  });

  it("answers with empty aggregate buckets when there is no config at all", async () => {
    rmSync(configPath(), { force: true });
    const { status, body } = await callModels();
    expect(status).toBe(200);
    expect(body.capabilities.chat).toEqual([]);
    expect(body.capabilities.image).toEqual([]);
    expect(body.capabilities.judge).toEqual([]);
    expect(body.recent).toEqual([]);
  });
});
