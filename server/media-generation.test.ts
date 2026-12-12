import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ATTACHMENTS_DIR } from "./attachments.ts";
import type { AppConfig } from "./config.ts";
import * as media from "./media-generation.ts";

// PNG and MP4 magic numbers: the decoder sniffs bytes, never a claimed type.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const MP4 = (() => {
  const bytes = Buffer.alloc(64);
  bytes.write('ftyp', 4, 'ascii');
  bytes.write('isom', 8, 'ascii');
  return bytes;
})();
// A file the sniff must refuse: the model answered with a page, not a clip.
const NOT_VIDEO = Buffer.from('<html>not a clip</html>', 'utf8');

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

// A fetch stub that records each call and answers from a queue.
function stubFetch(answers: Array<() => Response>) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const next = answers.shift();
    if (!next) throw new Error('unexpected call to ' + String(input));
    return next();
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const IMAGE_CUSTOM = { provider: 'custom' as const, enabled: true, chat: true, customUrl: 'https://images.example.com/v1', customModel: 'pic-model', customApiKey: 'sk-pic' };
const VIDEO_ON = { enabled: true, baseUrl: 'https://ark.example.com/api/v3', model: 'video-model', apiKey: 'ark-key' };
const IMAGE_READY: AppConfig = { imageGen: IMAGE_CUSTOM };
const VIDEO_READY: AppConfig = { videoGen: VIDEO_ON };
const BOTH: AppConfig = { imageGen: IMAGE_CUSTOM, videoGen: VIDEO_ON };

function generator(config: AppConfig, fetcher: typeof fetch) {
  return media.createMediaGenerator({ config: () => config, fetch: fetcher });
}

function sentBody(call: { init: RequestInit | undefined }): Record<string, unknown> {
  return JSON.parse(String(call.init?.body)) as Record<string, unknown>;
}

describe('picture generation', () => {
  it('writes only inside the throwaway home this suite gives every file', () => {
    expect(ATTACHMENTS_DIR.startsWith(join(homedir(), '.mengbot'))).toBe(true);
  });

  it('refuses while the switch, the chat use or the service is missing', async () => {
    const { fetcher } = stubFetch([]);
    const off = await generator({ imageGen: { ...IMAGE_CUSTOM, enabled: false } }, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(off).toMatchObject({ ok: false, error: expect.stringContaining('switched off') });
    const noChat = await generator({ imageGen: { ...IMAGE_CUSTOM, chat: false } }, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(noChat).toMatchObject({ ok: false, error: expect.stringContaining('conversation') });
    const unset = await generator({ imageGen: { provider: 'custom', enabled: true, chat: true } }, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(unset).toMatchObject({ ok: false, error: expect.stringContaining('No picture service') });
    const blank = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: '   ' });
    expect(blank).toMatchObject({ ok: false, error: expect.stringContaining('should show') });
  });

  it('asks the saved endpoint for base64 and saves the picture as an attachment', async () => {    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString('base64') }] })]);
    const result = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: '  a red fox  ', size: '1536x1024' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://images.example.com/v1/images/generations');
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer sk-pic');
    expect(sentBody(calls[0]!)).toEqual({ model: 'pic-model', prompt: 'a red fox', size: '1536x1024', n: 1, response_format: 'b64_json' });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved picture');
    expect(result.attachment.mime).toBe('image/png');
    expect(result.attachment.url.startsWith('/api/attachments/')).toBe(true);
    expect(result.attachment.url.endsWith('.png')).toBe(true);
    const name = result.attachment.url.slice('/api/attachments/'.length);
    expect(existsSync(join(ATTACHMENTS_DIR, name))).toBe(true);
    expect(readFileSync(join(ATTACHMENTS_DIR, name))).toEqual(PNG);
  });

  it("落到我们自己的网关时，地址是 /v1/images/generations 而不是 /v1/v1，模型来自 customModel", async () => {
    const gateway = { ...IMAGE_CUSTOM, customUrl: "https://apikey.mengbot.com.cn/v1", customModel: "hy-image-v3.5-preview" };
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString("base64") }] })]);
    const result = await generator({ imageGen: gateway }, fetcher).generate({ kind: "image", prompt: "一只猫" });
    expect(calls[0]!.url).toBe("https://apikey.mengbot.com.cn/v1/images/generations");
    expect(sentBody(calls[0]!).model).toBe("hy-image-v3.5-preview");
    expect(result.ok).toBe(true);
  });

  it('falls back to a square canvas for a size it does not accept', async () => {
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString('base64') }] })]);
    await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: 'a cat', size: '99999x12' });
    expect(sentBody(calls[0]!).size).toBe('1024x1024');
  });

  it('never downloads a URL a provider returns instead of the picture data', async () => {
    const { fetcher } = stubFetch([() => json({ data: [{ url: 'https://cdn.example.com/pic.png' }] })]);
    const result = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('b64_json') });
  });

  it('names the status, never the body, when the service refuses', async () => {
    const { fetcher } = stubFetch([() => json({ error: 'invalid key sk-secret' }, 401)]);
    const result = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    // 401 现在按分类说人话（钥匙不对），而不是把状态码丢给用户；body 里的密钥依然不许出现在消息里。
    expect(result.error).toContain('rejected this key');
    expect(result.failure).toMatchObject({ kind: 'invalid_key', retryable: false, switchVendor: false });
    expect(result.error).not.toContain('sk-secret');
  });

  it('turns a 402 into a top-up sentence with the price, and never suggests another vendor', async () => {
    const { fetcher } = stubFetch([() => json({
      error: 'insufficient_balance',
      topup_url: 'https://pay.mengbot.com.cn/account',
      needed: { points: 20, unit: 'image' },
    }, 402)]);
    const result = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.failure).toMatchObject({
      kind: 'insufficient_balance',
      switchVendor: false,
      retryable: false,
      topupUrl: 'https://pay.mengbot.com.cn/account',
      needed: { points: 20, unit: 'image' },
    });
    expect(result.error).toContain('20 image');
  });

  it('turns a 503 for this capability into a sentence that allows falling back', async () => {
    const { fetcher } = stubFetch([() => json({ error: 'no_available_candidate', capability: 'image' }, 503)]);
    const result = await generator(IMAGE_READY, fetcher).generate({ kind: 'image', prompt: 'a cat' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.failure).toMatchObject({ kind: 'capability_unavailable', switchVendor: true, capability: 'image' });
  });
});

describe('video generation', () => {
  it('refuses while the switch is off or the model is not set up', async () => {
    const { fetcher } = stubFetch([]);
    const off = await generator({ videoGen: { ...VIDEO_ON, enabled: false } }, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(off).toMatchObject({ ok: false, error: expect.stringContaining('switched off') });
    const unset = await generator({ videoGen: { enabled: true } }, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(unset).toMatchObject({ ok: false, error: expect.stringContaining('No video model') });
  });

  it('creates the task, polls it and saves the downloaded clip', async () => {
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'cgt-123' }),
      () => json({ status: 'running' }),
      () => json({ status: 'succeeded', content: { video_url: 'https://cdn.example.com/clip.mp4' } }),
      () => new Response(MP4, { status: 200 }),
    ]);
    const result = await generator(VIDEO_READY, fetcher).generate({ kind: 'video', prompt: 'a slow wave', durationSeconds: 5, ratio: '16:9' });
    expect(calls.map((call) => call.url)).toEqual([
      'https://ark.example.com/api/v3/contents/generations/tasks',
      'https://ark.example.com/api/v3/contents/generations/tasks/cgt-123',
      'https://ark.example.com/api/v3/contents/generations/tasks/cgt-123',
      'https://cdn.example.com/clip.mp4',
    ]);
    expect(sentBody(calls[0]!)).toEqual({ model: 'video-model', content: [{ type: 'text', text: 'a slow wave' }], duration: 5, ratio: '16:9' });
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer ark-key');
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved clip');
    expect(result.attachment.mime).toBe('video/mp4');
    expect(result.attachment.url.startsWith('/api/attachments/')).toBe(true);
    expect(result.attachment.url.endsWith('.mp4')).toBe(true);
  });

  it('leaves the shape out when the model was not asked for one', async () => {
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'cgt-1' }),
      () => json({ status: 'succeeded', content: { video_url: 'https://cdn.example.com/clip.mp4' } }),
      () => new Response(MP4, { status: 200 }),
    ]);
    await generator({ videoGen: { enabled: true, baseUrl: 'http://127.0.0.1:8080/v3', model: 'local-video' } }, fetcher).generate({ kind: 'video', prompt: 'a wave', durationSeconds: 900 });
    expect(sentBody(calls[0]!)).toEqual({ model: 'local-video', content: [{ type: 'text', text: 'a wave' }] });
  });

  it('reports a failed job in plain words', async () => {
    const { fetcher } = stubFetch([
      () => json({ id: 'cgt-9' }),
      () => json({ status: 'failed', error: { code: 'OutputVideoSensitiveContentDetected' } }),
    ]);
    const result = await generator(VIDEO_READY, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('could not make this clip') });
  });

  it('refuses a task answer without an id', async () => {
    const { fetcher } = stubFetch([() => json({ status: 'queued' })]);
    const result = await generator(VIDEO_READY, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('task id') });
  });

  it('refuses a downloaded file that is not a clip', async () => {
    const { fetcher } = stubFetch([
      () => json({ id: 'cgt-7' }),
      () => json({ status: 'succeeded', content: { video_url: 'https://cdn.example.com/page.html' } }),
      () => new Response(NOT_VIDEO, { status: 200 }),
    ]);
    const result = await generator(VIDEO_READY, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('not an MP4') });
  });

  it("speaks OpenAI's Videos API when the setting says so, and fetches the clip from /content", async () => {
    // What our gateway publishes: POST /videos, poll GET /videos/{id}, then the bytes behind /content.
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'video_abc123', status: 'queued' }),
      () => json({ id: 'video_abc123', status: 'completed' }),
      () => new Response(MP4, { status: 200 }),
    ]);
    const config: AppConfig = {
      videoGen: { enabled: true, protocol: 'openai-video', baseUrl: 'https://apikey.example.com/v1', model: 'mengbot-video', apiKey: 'sk-gl-1' },
    };
    const result = await generator(config, fetcher).generate({ kind: 'video', prompt: 'a slow wave', durationSeconds: 5, ratio: '16:9' });
    expect(calls.map((call) => call.url)).toEqual([
      'https://apikey.example.com/v1/videos',
      'https://apikey.example.com/v1/videos/video_abc123',
      'https://apikey.example.com/v1/videos/video_abc123/content',
    ]);
    // The Videos API takes seconds as a string and has no ratio field: nothing it does not accept is sent.
    expect(sentBody(calls[0]!)).toEqual({ model: 'mengbot-video', prompt: 'a slow wave', seconds: '5' });
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer sk-gl-1');
    expect(result.ok).toBe(true);
  });

  it('reports a failed Videos API job in plain words', async () => {
    const { fetcher } = stubFetch([
      () => json({ id: 'video_fail' }),
      () => json({ id: 'video_fail', status: 'failed', error: { code: 'moderation_blocked' } }),
    ]);
    const config: AppConfig = {
      videoGen: { enabled: true, protocol: 'openai-video', baseUrl: 'https://apikey.example.com/v1', model: 'mengbot-video' },
    };
    const result = await generator(config, fetcher).generate({ kind: 'video', prompt: 'a wave' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('could not make this clip') });
  });
});

describe('media settings', () => {
  it('reads the switches and the saved service without any secret', () => {
    expect(media.mediaSettings(BOTH)).toEqual({
      image: { enabled: true, chat: true, configured: true, provider: 'custom', model: 'pic-model' },
      video: { enabled: true, configured: true, model: 'video-model', baseUrl: 'https://ark.example.com/api/v3', protocol: 'ark-task' },
    });
    expect(JSON.stringify(media.mediaSettings(BOTH))).not.toContain('sk-pic');
    expect(JSON.stringify(media.mediaSettings(BOTH))).not.toContain('ark-key');
  });

  it('treats a setting with no protocol as the shape it was written in', () => {
    expect(media.mediaSettings({ videoGen: { baseUrl: 'https://x.example/v1', model: 'm' } }).video.protocol).toBe('ark-task');
    expect(media.mediaSettings({ videoGen: { baseUrl: 'https://x.example/v1', model: 'm', protocol: 'openai-video' } }).video.protocol).toBe('openai-video');
  });

  it('lists the tools only where the switches and the service allow them', () => {
    expect(media.imageChatAvailable(BOTH)).toBe(true);
    expect(media.imageChatAvailable({ imageGen: { ...IMAGE_CUSTOM, chat: false } })).toBe(false);
    expect(media.imageChatAvailable({ imageGen: { provider: 'custom', enabled: true, chat: true } })).toBe(false);
    expect(media.videoGenerationAvailable(BOTH)).toBe(true);
    expect(media.videoGenerationAvailable({ videoGen: { enabled: true } })).toBe(false);
    expect(media.videoGenerationAvailable({ videoGen: { ...VIDEO_ON, enabled: false } })).toBe(false);
  });
});
