// server/runtime/turn-image-ocr.ts
// DeepSeek Harness（ACP）的会话协议不收图片：这里把本轮图片读成文字，再注入该轮用户文本。
//
// 读图通道按序解析，不把任何一把钥匙当硬前置：
//   1. 设置里的 DeepSeek API Key（或 DEEPSEEK_API_KEY）→ 现成的 deepSeekOcr（server/deepseek/app-api.ts）；
//   2. 已登录的 MengBot 账号（apikey.mengbot.com.cn）→ OpenAI Chat 兼容的视觉模型，图片走 image_url data URI；
//   3. 都没有 → 仍不阻断发送：注入一行「不可用：未配置读图通道」，并保留图名与尺寸。
//
// 有界：单轮最多 4 张、并发 2、注入文字 20,000 字符。单张失败只降级为一行说明，不静默丢图。
import { readFile as readFileDefault } from "node:fs/promises";
import { basename } from "node:path";

import { gatewayCredential } from "../ai-model-resolver.ts";
import type { AppConfig } from "../config.ts";
import type { TurnImageInput } from "../contracts.ts";
import { deepSeekOcr, type DeepSeekAppOptions } from "../deepseek/app-api.ts";

/** 单轮最多转写几张图；多出来的会写进说明，不丢弃附件本身。 */
export const TURN_IMAGE_OCR_MAX_IMAGES = 4;
/** 注入的 OCR 文字上限（字符），避免一张长图挤掉对话本身。 */
export const TURN_IMAGE_OCR_MAX_CHARS = 20_000;
/** 同时在跑的读图请求数上限。 */
export const TURN_IMAGE_OCR_CONCURRENCY = 2;
/** 注入块的标记行；界面与日志都靠它认出「这段是图片转来的文字」。 */
export const TURN_IMAGE_OCR_PREFIX = "【图片转文字】";
export const TURN_IMAGE_OCR_UNAVAILABLE = "【图片转文字】不可用：未配置读图通道";
const OCR_READ_NOTE = "以下是从图片里识别出的文字（机器识别，可能有错）：";
/** MengBot 账号通道的模型顺序：先视觉专用，再通用多模态，最后 DeepSeek 的视觉实验模型。 */
export const VISION_OCR_MODELS = [
  "hy-vision-2.0-instruct",
  "glm-5v-turbo",
  "deepseek/deepseek-v4-flash-vision-exp",
] as const;
const VISION_TIMEOUT_MS = 120_000;
const VISION_OCR_PROMPT =
  "你是 OCR。逐字读出图片中的全部文字，保留原有换行与阅读顺序；不要描述图片、不要解释、不要翻译。图片里没有文字时只输出「（无文字）」。";

type OcrCall = typeof deepSeekOcr;
type FetchLike = typeof fetch;

export interface TurnImageOcrDeps {
  /** 注入用：测试替换 DeepSeek 应用 API 的调用。 */
  deepseekOcr?: OcrCall;
  /** 注入用：测试替换视觉模型的网络层。 */
  fetch?: FetchLike;
  /** 注入用：测试替换文件读取。 */
  readFile?: (path: string) => Promise<Uint8Array>;
  /** 注入用：测试替换图片尺寸解析。 */
  imageSize?: (bytes: Uint8Array) => ImageSize | null;
}

export interface ImageSize { width: number; height: number }

interface OcrEntry {
  text?: string;
  error?: string;
}

type ReadImage = (input: { bytes: Uint8Array; filename: string; mime: string }) => Promise<string>;

export type ImageTextChannel =
  | { kind: "deepseek"; read: ReadImage }
  | { kind: "account"; read: ReadImage }
  | { kind: "none" };

function imageName(image: TurnImageInput): string {
  return basename(image.path) || "image";
}

function imageLabel(index: number, image: TurnImageInput): string {
  return `第 ${index + 1} 张（${imageName(image)}）`;
}

function assemble(lines: readonly string[], omitted: number): string {
  const tail = omitted > 0
    ? `\n\n（另有 ${omitted} 张图没有转写：单轮最多读 ${TURN_IMAGE_OCR_MAX_IMAGES} 张。）`
    : "";
  return `${TURN_IMAGE_OCR_PREFIX}\n${OCR_READ_NOTE}\n\n${lines.join("\n\n")}${tail}`;
}

/** The workspace DeepSeek key: Settings first, then the same DEEPSEEK_API_KEY the Harness child receives. */
function deepSeekKeyOf(config: Pick<AppConfig, "deepseek">): string {
  const configured = config.deepseek?.key?.trim();
  if (configured) return configured;
  return process.env.DEEPSEEK_API_KEY?.trim() ?? "";
}

function pageText(result: Awaited<ReturnType<OcrCall>>): string {
  return result.pages
    .map((page) => page.text.trim())
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

function visionText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
        return (part as { text: string }).text;
      }
      return "";
    })
    .join("")
    .trim();
}

/** A 400/404 means this one model is unknown or unsupported: try the next. Anything else (auth, quota, network)
 *  would fail the same way for every model, so it stops the chain. */
function modelUnavailable(error: unknown): boolean {
  const status = (error as { status?: unknown }).status;
  return status === 400 || status === 404;
}

function modelError(model: string, status: number): Error & { status: number } {
  const hint = status === 402 ? "读图通道余额不足"
    : status === 401 || status === 403 ? "读图通道鉴权失败"
      : status === 429 ? "读图通道限流"
        : "";
  return Object.assign(new Error(`视觉模型 ${model} 返回 ${status}${hint ? `（${hint}）` : ""}`), { status });
}

async function readWithAccountVision(
  credential: { baseUrl: string; token: string },
  input: { bytes: Uint8Array; filename: string; mime: string },
  fetchImpl: FetchLike,
): Promise<string> {
  const dataUrl = `data:${input.mime};base64,${Buffer.from(input.bytes).toString("base64")}`;
  let lastFailure: unknown;
  for (const model of VISION_OCR_MODELS) {
    let response: Response;
    try {
      response = await fetchImpl(`${credential.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${credential.token}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          temperature: 0,
          max_tokens: 4096,
          messages: [
            { role: "system", content: VISION_OCR_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: "读出这张图片里的文字。" },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(`连不上读图通道（${model}）：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      lastFailure = modelError(model, response.status);
      if (modelUnavailable(lastFailure)) continue;
      throw lastFailure;
    }
    const payload = await response.json().catch(() => null) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    } | null;
    const text = visionText(payload?.choices?.[0]?.message?.content);
    if (text) return text;
    lastFailure = new Error(`视觉模型 ${model} 没有返回文字`);
  }
  throw lastFailure instanceof Error ? lastFailure : new Error("视觉模型都不可用");
}

function channelOf(config: AppConfig, deps: TurnImageOcrDeps): ImageTextChannel {
  const key = deepSeekKeyOf(config);
  if (key) {
    const ocr = deps.deepseekOcr ?? deepSeekOcr;
    const options: DeepSeekAppOptions = { key };
    return {
      kind: "deepseek",
      read: async (input) => {
        const text = pageText(await ocr(options, { bytes: input.bytes, filename: input.filename, mime: input.mime }));
        return text || "（这张图里没有识别出文字）";
      },
    };
  }
  const credential = gatewayCredential(config);
  if (credential) {
    const fetchImpl = deps.fetch ?? fetch;
    return { kind: "account", read: (input) => readWithAccountVision(credential, input, fetchImpl) };
  }
  return { kind: "none" };
}

/** Tiny header reader: enough to name an image's size without decoding it (PNG / GIF / WebP / JPEG). */
export function imageSizeOf(bytes: Uint8Array): ImageSize | null {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF") {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const format = buffer.toString("ascii", 12, 16);
    if (format === "VP8X") return { width: buffer.readUIntLE(24, 3) + 1, height: buffer.readUIntLE(27, 3) + 1 };
    if (format === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (format === "VP8 " && buffer.length >= 30) {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    }
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) return null;
      const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isStartOfFrame && offset + 9 < buffer.length) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

function sizeNote(size: ImageSize | null): string {
  return size ? `${size.width}×${size.height}` : "";
}

/**
 * 把一轮图片转成要注入用户文本的说明块。任何情况下都返回一段文字（图片列表为空时返回空串）：
 * 有通道就逐张读，没通道就说明不可用并保留图名与尺寸；调用方不需要判空，也不存在静默丢图。
 */
export async function turnImageOcrText(
  config: AppConfig,
  images: readonly TurnImageInput[],
  deps: TurnImageOcrDeps = {},
): Promise<string> {
  if (images.length === 0) return "";
  const admitted = images.slice(0, TURN_IMAGE_OCR_MAX_IMAGES);
  const omitted = images.length - admitted.length;
  const readFile = deps.readFile ?? ((path: string) => readFileDefault(path));
  const sizeOf = deps.imageSize ?? imageSizeOf;
  const channel = channelOf(config, deps);

  if (channel.kind === "none") {
    const described = await Promise.all(admitted.map(async (image) => {
      let size: ImageSize | null = null;
      try {
        size = sizeOf(await readFile(image.path));
      } catch {
        size = null;
      }
      const note = sizeNote(size);
      return note ? `${imageName(image)}（${note}）` : imageName(image);
    }));
    const tail = omitted > 0 ? `\n\n（另有 ${omitted} 张图没有列名：单轮最多读 ${TURN_IMAGE_OCR_MAX_IMAGES} 张。）` : "";
    return `${TURN_IMAGE_OCR_UNAVAILABLE}\n图片：${described.join("、")}${tail}`;
  }

  const entries: OcrEntry[] = new Array<OcrEntry>(admitted.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= admitted.length) return;
      const image = admitted[index]!;
      try {
        const bytes = await readFile(image.path);
        entries[index] = { text: await channel.read({ bytes, filename: imageName(image), mime: image.mime }) };
      } catch (error) {
        entries[index] = { error: error instanceof Error ? error.message : String(error) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(TURN_IMAGE_OCR_CONCURRENCY, admitted.length) }, () => worker()));

  const lines: string[] = [];
  let used = 0;
  let truncated = false;
  entries.forEach((entry, index) => {
    const head = imageLabel(index, admitted[index]!);
    if (entry.error !== undefined) {
      lines.push(`${head}：没读出来——${entry.error}`);
      return;
    }
    let text = entry.text ?? "";
    const room = TURN_IMAGE_OCR_MAX_CHARS - used;
    if (text.length > room) {
      text = `${text.slice(0, Math.max(0, room))}…`;
      truncated = true;
    }
    used += text.length;
    lines.push(`${head}：\n${text}`);
  });
  if (truncated) lines.push(`（图片文字超过 ${TURN_IMAGE_OCR_MAX_CHARS.toLocaleString("en-US")} 字符，后面的已截断。）`);
  return assemble(lines, omitted);
}
