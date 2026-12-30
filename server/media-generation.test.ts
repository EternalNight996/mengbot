import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { ATTACHMENTS_DIR } from "./attachments.ts";
import type { AppConfig } from "./config.ts";
import * as media from "./media-generation.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";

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
const GATEWAY_VIDEO = {
  mengbotAccount: { connected: true, token: 'mb-gw-token', baseUrl: 'https://gw.example/v1' },
  ai: { takeover: true, caps: {} },
  // Deliberately stale own-provider settings: a gateway clip must report and bill the model the resolver sends.
  videoGen: { enabled: true, baseUrl: 'https://own.example/v1', model: 'stale-own-video', apiKey: 'sk-own-video' },
} as AppConfig;
const GATEWAY_IMAGE = {
  mengbotAccount: { connected: true, token: 'mb-image-token', baseUrl: 'https://gw.example/v1' },
  ai: { takeover: true, caps: {} },
  // The saved own-provider picture model is stale; a gateway picture must report what the resolver actually sent.
  imageGen: { provider: 'custom', enabled: true, chat: true, customUrl: 'https://own-images.example/v1', customModel: 'seedream-image-v5.0-flash', customApiKey: 'sk-stale-own-image' },
} as AppConfig;

function gatewayCatalog(protocol: 'ark-task' | 'openai-video', model: string, label: string): VendorBundle[] {
  return [{
    id: 'mengbot', name: 'MengBot', keyUrl: '', docsUrl: '',
    capabilities: { video: { baseUrl: 'https://gw.example/v1', model: 'catalog-default', auth: 'bearer', protocol, tiers: [{ id: 'fast', label, model, points: 10 }] } },
  }, ...VENDOR_BUNDLES];
}

function gatewayImageCatalog(model: string, label: string): VendorBundle[] {
  return [{
    id: 'mengbot', name: 'MengBot', keyUrl: '', docsUrl: '',
    capabilities: { image: { baseUrl: 'https://gw.example/v1', model: 'catalog-default', auth: 'bearer', tiers: [{ id: 'pro', label, model, points: 5 }] } },
  }, ...VENDOR_BUNDLES];
}

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, 'static'));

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
    expect(result.attachment).toMatchObject({ model: 'pic-model', modelLabel: 'pic-model', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
    const name = result.attachment.url.slice('/api/attachments/'.length);
    expect(existsSync(join(ATTACHMENTS_DIR, name))).toBe(true);
    expect(readFileSync(join(ATTACHMENTS_DIR, name))).toEqual(PNG);
  });

  it("落到我们自己的网关时，地址是 /v1/images/generations 而不是 /v1/v1，模型来自 customModel", async () => {
    const gateway = { ...IMAGE_CUSTOM, customUrl: "https://apikey.mengbot.com.cn/api/v1", customModel: "hy-image-v3.5-preview" };
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString("base64") }] })]);
    const result = await generator({ imageGen: gateway }, fetcher).generate({ kind: "image", prompt: "一只猫" });
    expect(calls[0]!.url).toBe("https://apikey.mengbot.com.cn/api/v1/images/generations");
    expect(sentBody(calls[0]!).model).toBe("hy-image-v3.5-preview");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved picture');
    expect(result.attachment).toMatchObject({ model: 'hy-image-v3.5-preview', modelLabel: 'hy-image-v3.5-preview', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
  });

  it('tags a MengBot gateway picture with the resolved model it actually sent, not the stale own-model setting', async () => {
    setAiCatalogForTesting(gatewayImageCatalog('seedream-image-v5.5-pro', 'Seedream 5.5 Pro'), 'aggregate');
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString('base64') }] })]);
    const result = await generator(GATEWAY_IMAGE, fetcher).generate({ kind: 'image', prompt: 'a red fox', size: '1536x1024' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://gw.example/v1/images/generations');
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer mb-image-token');
    expect(sentBody(calls[0]!)).toEqual({ model: 'seedream-image-v5.5-pro', prompt: 'a red fox', size: '1536x1024', n: 1, response_format: 'b64_json' });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved gateway picture');
    expect(result.attachment).toMatchObject({ mime: 'image/png', model: 'seedream-image-v5.5-pro', modelLabel: 'Seedream 5.5 Pro', source: 'mb' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
    expect(result.attachment.model).not.toBe(GATEWAY_IMAGE.imageGen?.customModel);
  });

  it('tags an own OpenAI picture with the resolved public model id and its friendly label', async () => {
    const config = { imageGen: { provider: 'openai', enabled: true, chat: true, key: 'sk-openai-pic' } } as AppConfig;
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString('base64') }] })]);
    const result = await generator(config, fetcher).generate({ kind: 'image', prompt: 'a red fox', size: '1024x1536' });
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/images/generations');
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer sk-openai-pic');
    expect(sentBody(calls[0]!)).toEqual({ model: 'gpt-image-2', prompt: 'a red fox', size: '1024x1536', n: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved OpenAI picture');
    expect(result.attachment).toMatchObject({ mime: 'image/png', model: 'gpt-image-2', modelLabel: 'GPT Image 2', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
  });

  it('tags an own xAI picture with the resolved model id it actually sent', async () => {
    const config = { imageGen: { provider: 'xai', enabled: true, chat: true }, xai: { key: 'sk-xai-pic' } } as AppConfig;
    const { fetcher, calls } = stubFetch([() => json({ data: [{ b64_json: PNG.toString('base64') }] })]);
    const result = await generator(config, fetcher).generate({ kind: 'image', prompt: 'a red fox' });
    expect(calls[0]!.url).toBe('https://api.x.ai/v1/images/generations');
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer sk-xai-pic');
    expect(sentBody(calls[0]!)).toEqual({ model: 'grok-imagine-image-2.0', prompt: 'a red fox', response_format: 'b64_json', aspect_ratio: '1:1' });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved xAI picture');
    expect(result.attachment).toMatchObject({ mime: 'image/png', model: 'grok-imagine-image-2.0', modelLabel: 'Grok Imagine 2.0', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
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
    expect(result).not.toHaveProperty('attachment');
    expect(result).not.toHaveProperty('model');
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
    expect(result).not.toHaveProperty('attachment');
    expect(result).not.toHaveProperty('model');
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
    expect(result.attachment).toMatchObject({ model: 'video-model', modelLabel: 'video-model', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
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
    expect(result).not.toHaveProperty('attachment');
    expect(result).not.toHaveProperty('model');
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
    if (!result.ok) throw new Error('expected a saved clip');
    expect(result.attachment).toMatchObject({ model: 'mengbot-video', modelLabel: 'mengbot-video', source: 'own' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
  });

  it('tags a MengBot gateway Ark clip with the resolved model it sent, not the stale own-model setting', async () => {
    setAiCatalogForTesting(gatewayCatalog('ark-task', 'gw-seedance-fast', 'Seedance Fast'), 'aggregate');
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'gw-cgt-1' }),
      () => json({ status: 'succeeded', content: { video_url: 'https://cdn.example.com/gateway-clip.mp4' } }),
      () => new Response(MP4, { status: 200 }),
    ]);
    const result = await generator(GATEWAY_VIDEO, fetcher).generate({ kind: 'video', prompt: 'a slow wave', durationSeconds: 4 });
    expect(calls.map((call) => call.url)).toEqual([
      'https://gw.example/v1/contents/generations/tasks',
      'https://gw.example/v1/contents/generations/tasks/gw-cgt-1',
      'https://cdn.example.com/gateway-clip.mp4',
    ]);
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer mb-gw-token');
    expect(sentBody(calls[0]!).model).toBe('gw-seedance-fast');
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved gateway clip');
    expect(result.attachment).toMatchObject({ mime: 'video/mp4', model: 'gw-seedance-fast', modelLabel: 'Seedance Fast', source: 'mb' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
    expect(result.attachment.model).not.toBe(GATEWAY_VIDEO.videoGen?.model);
  });

  it('tags a MengBot gateway OpenAI-video clip with the resolved model it sent, not the stale own-model setting', async () => {
    setAiCatalogForTesting(gatewayCatalog('openai-video', 'gw-video-fast', 'Gateway Video Fast'), 'aggregate');
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'video_gw_1', status: 'queued' }),
      () => json({ id: 'video_gw_1', status: 'completed' }),
      () => new Response(MP4, { status: 200 }),
    ]);
    const result = await generator(GATEWAY_VIDEO, fetcher).generate({ kind: 'video', prompt: 'a slow wave', durationSeconds: 4 });
    expect(calls.map((call) => call.url)).toEqual([
      'https://gw.example/v1/videos',
      'https://gw.example/v1/videos/video_gw_1',
      'https://gw.example/v1/videos/video_gw_1/content',
    ]);
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Bearer mb-gw-token');
    expect(sentBody(calls[0]!).model).toBe('gw-video-fast');
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a saved gateway clip');
    expect(result.attachment).toMatchObject({ mime: 'video/mp4', model: 'gw-video-fast', modelLabel: 'Gateway Video Fast', source: 'mb' });
    expect(result.attachment.model).toBe(sentBody(calls[0]!).model);
    expect(result.attachment.model).not.toBe(GATEWAY_VIDEO.videoGen?.model);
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
    expect(result).not.toHaveProperty('attachment');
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

  it('animates a picture already saved in the conversation, as a data URL on both video wires', async () => {
    mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    const name = 'first-frame-' + process.pid + '.png';
    writeFileSync(join(ATTACHMENTS_DIR, name), PNG);
    const attachment = '/api/attachments/' + name;
    try {
      // OpenAI's Videos wire (what our gateway publishes): input_reference carries the first frame.
      const openAi = stubFetch([
        () => json({ id: 'video_img_1', status: 'queued' }),
        () => json({ id: 'video_img_1', status: 'completed' }),
        () => new Response(MP4, { status: 200 }),
      ]);
      const openAiConfig: AppConfig = {
        videoGen: { enabled: true, protocol: 'openai-video', baseUrl: 'https://apikey.example.com/v1', model: 'mengbot-video', apiKey: 'sk-gl-1' },
      };
      const first = await generator(openAiConfig, openAi.fetcher).generate({ kind: 'video', prompt: 'the skateboarder rolls on', durationSeconds: 5, image: attachment });
      expect(first.ok).toBe(true);
      expect(sentBody(openAi.calls[0]!)).toMatchObject({
        model: 'mengbot-video', prompt: 'the skateboarder rolls on', seconds: '5',
        input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      });
      const frame = String(sentBody(openAi.calls[0]!).input_reference);
      expect(Buffer.from(frame.split(',')[1]!, 'base64').equals(PNG)).toBe(true);

      // Ark's task wire: the picture is an image_url content part before the motion prompt.
      const ark = stubFetch([
        () => json({ id: 'cgt-img' }),
        () => json({ status: 'succeeded', content: { video_url: 'https://cdn.example.com/clip.mp4' } }),
        () => new Response(MP4, { status: 200 }),
      ]);
      const second = await generator(VIDEO_READY, ark.fetcher).generate({ kind: 'video', prompt: 'the skateboarder rolls on', image: attachment });
      expect(second.ok).toBe(true);
      expect(sentBody(ark.calls[0]!).content).toEqual([
        { type: 'text', text: 'the skateboarder rolls on' },
        { type: 'image_url', image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) } },
      ]);
    } finally {
      rmSync(join(ATTACHMENTS_DIR, name), { force: true });
    }
  });

  it('passes an https first-frame address through and makes nothing for a picture outside the conversation', async () => {
    const { fetcher, calls } = stubFetch([
      () => json({ id: 'video_img_2', status: 'queued' }),
      () => json({ id: 'video_img_2', status: 'completed' }),
      () => new Response(MP4, { status: 200 }),
    ]);
    const config: AppConfig = {
      videoGen: { enabled: true, protocol: 'openai-video', baseUrl: 'https://apikey.example.com/v1', model: 'mengbot-video', apiKey: 'sk-gl-1' },
    };
    const remote = await generator(config, fetcher).generate({ kind: 'video', prompt: 'a wave', image: 'https://images.example.com/frame.png' });
    expect(remote.ok).toBe(true);
    expect(sentBody(calls[0]!).input_reference).toBe('https://images.example.com/frame.png');

    const untouched = stubFetch([]);
    const missing = await generator(config, untouched.fetcher).generate({ kind: 'video', prompt: 'a wave', image: '/api/attachments/does-not-exist.png' });
    expect(missing).toMatchObject({ ok: false, error: expect.stringContaining('not saved in this conversation') });
    const foreign = await generator(config, untouched.fetcher).generate({ kind: 'video', prompt: 'a wave', image: 'C:\\Windows\\win.ini' });
    expect(foreign).toMatchObject({ ok: false, error: expect.stringContaining('/api/attachments/') });
    expect(untouched.calls).toHaveLength(0);
  });

  it('lists the tools only where the switches and the service allow them', () => {
    expect(media.imageChatAvailable(BOTH)).toBe(true);
    expect(media.imageChatAvailable({ imageGen: { ...IMAGE_CUSTOM, chat: false } })).toBe(false);
    expect(media.imageChatAvailable({ imageGen: { provider: 'custom', enabled: true, chat: true } })).toBe(false);
    expect(media.videoGenerationAvailable(BOTH)).toBe(true);
    expect(media.videoGenerationAvailable({ videoGen: { enabled: true } })).toBe(false);
    expect(media.videoGenerationAvailable({ videoGen: { ...VIDEO_ON, enabled: false } })).toBe(false);
  });

  it('honors a picture or video model pinned in the unified AI settings without any old switch', () => {
    // A gateway account plus a fixed capability choice; no legacy imageGen / videoGen on the config at all.
    const gateway = { connected: true, token: 'gw-token', baseUrl: 'https://gw.example/v1' };
    const pinned: AppConfig = {
      mengbotAccount: gateway,
      ai: {
        takeover: true,
        caps: {
          image: { mode: 'fixed', modelId: 'mb:my-image' },
          video: { mode: 'fixed', modelId: 'mb:my-video' },
        },
      },
    } as AppConfig;
    expect(media.imageChatAvailable(pinned)).toBe(true);
    expect(media.videoGenerationAvailable(pinned)).toBe(true);
    expect(media.mediaChatAllowed(pinned, 'image')).toBe(true);
    expect(media.mediaChatAllowed(pinned, 'video')).toBe(true);
    // Switching the old capability off is still the person saying no, even while a model stays pinned.
    expect(media.imageChatAvailable({ ...pinned, imageGen: { enabled: false } })).toBe(false);
    expect(media.imageChatAvailable({ ...pinned, imageGen: { chat: false } })).toBe(false);
    expect(media.videoGenerationAvailable({ ...pinned, videoGen: { enabled: false } })).toBe(false);
    // Automatic with no switch is not consent: the legacy gate keeps holding.
    const automatic: AppConfig = { ...pinned, ai: { takeover: true, caps: { image: { mode: 'auto' }, video: { mode: 'auto' } } } } as AppConfig;
    expect(media.imageChatAvailable(automatic)).toBe(false);
    expect(media.videoGenerationAvailable(automatic)).toBe(false);
  });

  it('refuses to generate once the old switch says off even with a pinned model', async () => {
    const { fetcher } = stubFetch([]);
    const pinnedOff: AppConfig = {
      imageGen: { ...IMAGE_CUSTOM, enabled: false },
      videoGen: { ...VIDEO_ON, enabled: false },
      mengbotAccount: { connected: true, token: 'gw-token', baseUrl: 'https://gw.example/v1' },
      ai: {
        takeover: true,
        caps: {
          image: { mode: 'fixed', modelId: 'mb:my-image' },
          video: { mode: 'fixed', modelId: 'mb:my-video' },
        },
      },
    } as AppConfig;
    expect(await generator(pinnedOff, fetcher).generate({ kind: 'image', prompt: 'a cat' })).toMatchObject({ ok: false });
    expect(await generator(pinnedOff, fetcher).generate({ kind: 'video', prompt: 'a wave' })).toMatchObject({ ok: false });
  });
});
