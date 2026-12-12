import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import type { TurnImageInput } from "../contracts.ts";
import {
  TURN_IMAGE_OCR_MAX_CHARS,
  TURN_IMAGE_OCR_MAX_IMAGES,
  TURN_IMAGE_OCR_PREFIX,
  TURN_IMAGE_OCR_UNAVAILABLE,
  VISION_OCR_MODELS,
  imageSizeOf,
  turnImageOcrText,
} from "./turn-image-ocr.ts";

/** A 2×3 PNG header: enough for the size reader, which never decodes the pixels. */
const PNG_2X3 = (() => {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(2, 16);
  bytes.writeUInt32BE(3, 20);
  return bytes;
})();

const KEYED = { deepseek: { key: "sk-test" } } as AppConfig;
const ACCOUNT = {
  mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
} as AppConfig;
const NO_CHANNEL = {} as AppConfig;

let scratch = "";
let savedEnvKey: string | undefined;

function image(name: string, bytes: Buffer = PNG_2X3): TurnImageInput {
  const path = join(scratch, name);
  writeFileSync(path, bytes);
  return { path, mime: "image/png", bytes: bytes.length };
}

function result(text: string) {
  return { pageCount: 1, pages: [{ index: 0, text }] };
}

function chatCompletion(content: unknown, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "mengbot-image-ocr-"));
  // The machine may export DEEPSEEK_API_KEY: the "no channel" cases must be deterministic.
  savedEnvKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
  if (savedEnvKey !== undefined) process.env.DEEPSEEK_API_KEY = savedEnvKey;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("turnImageOcrText channel resolution", () => {
  it("uses the DeepSeek app API when a key is configured", async () => {
    const ocr = vi.fn(async (_options: unknown, input: { filename: string }) => result(`text of ${input.filename}`));
    const fetchImpl = vi.fn();
    const text = await turnImageOcrText(KEYED, [image("a.png"), image("b.png")], { deepseekOcr: ocr, fetch: fetchImpl });

    expect(ocr).toHaveBeenCalledTimes(2);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(text).toMatch(new RegExp(`^${TURN_IMAGE_OCR_PREFIX}`));
    expect(text).toContain("第 1 张（a.png）：");
    expect(text).toContain("text of a.png");
    expect(text).toContain("text of b.png");
    expect(text.indexOf("text of a.png")).toBeLessThan(text.indexOf("text of b.png"));
  });

  it("falls back to the signed-in MengBot account's vision model when there is no DeepSeek key", async () => {
    const fetchImpl = vi.fn(async () => chatCompletion("CODE 7391"));
    const text = await turnImageOcrText(ACCOUNT, [image("shot.png")], { fetch: fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://gw.example/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer mb-test");
    const body = JSON.parse(String(init.body)) as {
      model: string;
      messages: Array<{ content: unknown }>;
    };
    expect(body.model).toBe(VISION_OCR_MODELS[0]);
    expect(JSON.stringify(body)).toContain("data:image/png;base64,");
    expect(text).toContain("CODE 7391");
  });

  it("tries the next vision model when the account gateway does not know one", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("unknown model", { status: 404 }))
      .mockResolvedValueOnce(chatCompletion("second model text"));
    const text = await turnImageOcrText(ACCOUNT, [image("a.png")], { fetch: fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const models = fetchImpl.mock.calls.map((call) => {
      const init = (call as unknown as [string, RequestInit])[1];
      return (JSON.parse(String(init.body)) as { model: string }).model;
    });
    expect(models).toEqual([VISION_OCR_MODELS[0], VISION_OCR_MODELS[1]]);
    expect(text).toContain("second model text");
  });

  it("stops the model chain on a payment or auth failure instead of trying every model", async () => {
    const fetchImpl = vi.fn(async () => new Response("{\"error\":\"insufficient_balance\"}", { status: 402 }));
    const text = await turnImageOcrText(ACCOUNT, [image("a.png")], { fetch: fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(text).toContain("读图通道余额不足");
  });

  it("still sends when no channel is configured: one line with names and sizes", async () => {
    const ocr = vi.fn();
    const fetchImpl = vi.fn();
    const text = await turnImageOcrText(NO_CHANNEL, [image("a.png"), image("b.png")], { deepseekOcr: ocr, fetch: fetchImpl });

    expect(ocr).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(text.startsWith(TURN_IMAGE_OCR_UNAVAILABLE)).toBe(true);
    expect(text).toContain("a.png（2×3）");
    expect(text).toContain("b.png（2×3）");
  });

  it("keeps the readable images and names the one that failed", async () => {
    const ocr = vi.fn(async (_options: unknown, input: { filename: string }) => {
      if (input.filename === "broken.png") throw new Error("OCR 返回了读不懂的结果");
      return result("invoice total 42");
    });
    const text = await turnImageOcrText(KEYED, [image("ok.png"), image("broken.png")], { deepseekOcr: ocr });

    expect(text).toContain("invoice total 42");
    expect(text).toContain("没读出来——OCR 返回了读不懂的结果");
    expect(text).not.toContain("broken.png）：\n");
  });

  it("still produces a block when every image fails, so nothing is silently dropped", async () => {
    const ocr = vi.fn(async () => { throw new Error("network down"); });
    const text = await turnImageOcrText(KEYED, [image("a.png"), image("b.png")], { deepseekOcr: ocr });

    expect(text).toMatch(new RegExp(`^${TURN_IMAGE_OCR_PREFIX}`));
    expect(text.match(/没读出来——network down/g)).toHaveLength(2);
  });

  it("reports a read failure for an attachment that vanished before reading", async () => {
    const missing: TurnImageInput = { path: join(scratch, "gone.png"), mime: "image/png", bytes: 10 };
    const ocr = vi.fn(async () => result("never"));
    const text = await turnImageOcrText(KEYED, [missing], { deepseekOcr: ocr });

    expect(ocr).not.toHaveBeenCalled();
    expect(text).toContain("没读出来——");
  });

  it("reads at most four images per turn and names the rest", async () => {
    const ocr = vi.fn(async (_options: unknown, input: { filename: string }) => result(input.filename));
    const images = Array.from({ length: TURN_IMAGE_OCR_MAX_IMAGES + 2 }, (_, index) => image(`p${index}.png`));
    const text = await turnImageOcrText(KEYED, images, { deepseekOcr: ocr });

    expect(ocr).toHaveBeenCalledTimes(TURN_IMAGE_OCR_MAX_IMAGES);
    expect(text).toContain(`另有 2 张图没有转写：单轮最多读 ${TURN_IMAGE_OCR_MAX_IMAGES} 张`);
  });

  it("caps the injected characters and says the tail was cut", async () => {
    const ocr = vi.fn(async () => result("字".repeat(TURN_IMAGE_OCR_MAX_CHARS + 500)));
    const text = await turnImageOcrText(KEYED, [image("long.png")], { deepseekOcr: ocr });

    expect(text).toContain(`超过 ${TURN_IMAGE_OCR_MAX_CHARS.toLocaleString("en-US")} 字符`);
    expect(text.length).toBeLessThan(TURN_IMAGE_OCR_MAX_CHARS + 500);
  });

  it("falls back to the DEEPSEEK_API_KEY the Harness child also reads", async () => {
    const saved = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = "sk-env";
    try {
      const ocr = vi.fn(async () => result("env key text"));
      const text = await turnImageOcrText(NO_CHANNEL, [image("a.png")], { deepseekOcr: ocr });

      expect(ocr).toHaveBeenCalledWith(expect.objectContaining({ key: "sk-env" }), expect.anything());
      expect(text).toContain("env key text");
    } finally {
      if (saved === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = saved;
    }
  });

  it("runs at most two reads at once", async () => {
    let active = 0;
    let peak = 0;
    const ocr = vi.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return result("ok");
    });
    await turnImageOcrText(KEYED, [image("a.png"), image("b.png"), image("c.png"), image("d.png")], { deepseekOcr: ocr });

    expect(peak).toBeLessThanOrEqual(2);
    expect(ocr).toHaveBeenCalledTimes(4);
  });

  it("returns an empty block for a turn without images", async () => {
    await expect(turnImageOcrText(KEYED, [])).resolves.toBe("");
  });
});

describe("imageSizeOf", () => {
  it("reads PNG dimensions from the header", () => {
    expect(imageSizeOf(PNG_2X3)).toEqual({ width: 2, height: 3 });
  });

  it("returns null for bytes that are not a known image format", () => {
    expect(imageSizeOf(Buffer.from("not an image"))).toBeNull();
  });
});
