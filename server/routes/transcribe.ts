// 语音转文字：页面把录音以 base64 交给本机服务，服务端按设置转写。
//
// 三条路，同形返回 { text, seconds? }：
//   · openai-compatible：`config.transcribe` 的地址 + 钥匙，打 {base}/audio/transcriptions（我们自己的聚合网关走这条）
//   · moss：`config.tts.mossKey` + MOSS 私有接口（原有行为，保留）
//   · deepseek：同一把 DeepSeek API Key，打 DeepSeek 的 /v1/tools/asr（只收 WAV / Ogg Opus）
// 没有钥匙就直说（409），不悄悄用别的厂商顶上。
import type { AppConfig } from "../config.ts";
import { transcriptionProvider } from "../transcribe-choice.ts";
import { transcribe as transcribeMoss } from "../tts/moss.ts";
import { transcribe as transcribeDeepSeek } from "../tts/deepseek.ts";
import { transcribeOpenAiCompatible } from "../tts/openai-transcribe.ts";
import { fixedAppliesTo, resolveAiModel } from "../ai-model-resolver.ts";
import { PASS, type RouteHandler } from "./table.ts";

export { transcriptionProvider } from "../transcribe-choice.ts";

export type TranscribeResult = { text: string; seconds?: number };
export type TranscribeRunner = (audio: Uint8Array, mime: string, model?: string) => Promise<TranscribeResult>;

export interface TranscribeRunnerDeps {
  /** 注入用：整条路替换（测试）。 */
  transcribe?: TranscribeRunner;
  /** 注入用：只替换 OpenAI 兼容这一支。 */
  transcribeCompatible?: typeof transcribeOpenAiCompatible;
  /** 注入用：只替换 DeepSeek 这一支。 */
  transcribeDeepSeek?: typeof transcribeDeepSeek;
}

export interface TranscribeRouteDeps extends TranscribeRunnerDeps {
  config(): AppConfig;
  /** 转写完把这通录音记进账本（按秒）。只在这条请求带了机器人/会话时调用，否则无处挂账。 */
  book?: (input: { seconds: number; model?: string; botId?: string; threadId?: string }) => void;
}

export type ResolvedTranscription =
  | { ok: true; run: TranscribeRunner; provider: "openai-compatible" | "moss" | "deepseek"; viaMb: boolean; gatewayModel?: string }
  | { ok: false; status: 409; error: string };

/**
 * 解析本机已配置的语音转写能力（纯配置判断，不碰网络），返回同一套路由实际会用的执行器。
 * /api/transcribe 与视频组装工作台共用这一入口，避免两处各猜一套钥匙/厂商。
 */
export function resolveTranscription(cfg: AppConfig, deps: TranscribeRunnerDeps = {}): ResolvedTranscription {
  const runCompatible = deps.transcribeCompatible ?? transcribeOpenAiCompatible;
  const runDeepSeek = deps.transcribeDeepSeek ?? transcribeDeepSeek;
  const legacyProvider = transcriptionProvider(cfg);
  const resolved = resolveAiModel(cfg, "asr");
  // A fixed own:* pin may select a different configured ASR adapter than the legacy transcribe.provider.
  // Only the resolver-approved adapter is dispatched, and only with that adapter's own credential.
  const provider = resolved.ok && resolved.source === "own" && (resolved.provider === "openai-compatible" || resolved.provider === "moss" || resolved.provider === "deepseek")
    ? resolved.provider : legacyProvider;
  const compatibleBase = cfg.transcribe?.baseUrl?.trim() ?? "";
  const compatibleKey = cfg.transcribe?.key?.trim() ?? "";
  const mossKey = cfg.tts?.mossKey?.trim() ?? "";
  const deepSeekKey = cfg.deepseek?.key?.trim() ?? "";
  const compatUsable = provider === "openai-compatible" ? Boolean(compatibleBase && compatibleKey)
    : provider === "deepseek" ? Boolean(deepSeekKey) : Boolean(mossKey);
  const useMb = resolved.ok && resolved.source === "mb";
  if (!resolved.ok && fixedAppliesTo("asr", cfg)) {
    return {
      ok: false, status: 409,
      error: resolved.code === "not-wired"
        ? "这个固定语音模型还没接入转写；请换一个模型或改回自动适配。"
        : "固定的语音模型当前不可用；请换一个模型或改回自动适配。",
    };
  }
  if (resolved.ok && resolved.source === "own" && resolved.provider !== provider && !(provider === "openai-compatible" && resolved.provider === "openai-compatible")) {
    return { ok: false, status: 409, error: "这个固定语音模型还没接入转写；请换一个模型或改回自动适配。" };
  }
  if (!useMb && !compatUsable) {
    return {
      ok: false, status: 409,
      error: provider === "openai-compatible"
        ? "语音转写还没有地址或钥匙：设置 → 模型与能力里选 MengBot 聚合并填一把钥匙。"
        : provider === "deepseek"
          ? "语音转写还没有钥匙：设置 → 模型与提供方里填一把 DeepSeek API Key。"
          : "语音转写还没有密钥：设置 → 语音里填 MOSS 的 key。",
    };
  }
  const configuredModel = cfg.transcribe?.model?.trim();
  const run: TranscribeRunner = deps.transcribe ?? ((audio, audioMime, asked) => {
    if (useMb && resolved.ok && resolved.gateway) {
      return runCompatible(audio, audioMime, {
        baseUrl: resolved.gateway.baseUrl,
        key: resolved.gateway.token,
        // The aggregate transcription model is the resolved ASR one; a caller-supplied hint (or a TTS pin)
        // can never turn this multipart request into speech synthesis or another speech model.
        model: resolved.model,
      });
    }
    if (provider === "openai-compatible") {
      return runCompatible(audio, audioMime, {
        baseUrl: compatibleBase,
        key: compatibleKey,
        model: asked ?? configuredModel,
      });
    }
    if (provider === "deepseek") return runDeepSeek(audio, audioMime, deepSeekKey);
    return transcribeMoss(audio, audioMime, mossKey, asked);
  });
  return { ok: true, run, provider, viaMb: useMb, ...(useMb && resolved.ok ? { gatewayModel: resolved.model } : {}) };
}

const MAX_BYTES = 25 * 1024 * 1024;

export function createTranscribeRoutes(deps: TranscribeRouteDeps): RouteHandler {
  return async ({ res, path, method, json, readBody, req }) => {
    if (path !== "/api/transcribe" || method !== "POST") return PASS;
    const cfg = deps.config();
    const transcription = resolveTranscription(cfg, deps);
    if (!transcription.ok) return json(res, transcription.status, { error: transcription.error });
    let body: { audio?: unknown; mime?: unknown; model?: unknown; botId?: unknown; threadId?: unknown };
    try {
      body = await readBody(req, MAX_BYTES * 2) as typeof body;
    } catch {
      return json(res, 400, { error: "请求格式不对" });
    }
    const base64 = typeof body?.audio === "string" ? body.audio : "";
    if (!base64) return json(res, 400, { error: "缺少音频" });
    let bytes: Buffer;
    try {
      bytes = Buffer.from(base64, "base64");
    } catch {
      return json(res, 400, { error: "音频不是合法的 base64" });
    }
    if (!bytes.byteLength) return json(res, 400, { error: "音频是空的" });
    if (bytes.byteLength > MAX_BYTES) return json(res, 413, { error: "音频太大（上限 25 MB）" });
    const mime = typeof body.mime === "string" && body.mime.startsWith("audio/") ? body.mime : "audio/wav";
    const model = typeof body.model === "string" ? body.model : undefined;
    try {
      const result = await transcription.run(new Uint8Array(bytes), mime, model);
      // 账本按秒记：接口自己报的时长优先，报不出来就不记（不猜）。
      const botId = typeof body?.botId === "string" ? body.botId.trim() : "";
      const threadId = typeof body?.threadId === "string" ? body.threadId.trim() : "";
      const bookedModel = transcription.viaMb ? transcription.gatewayModel : transcription.provider === "deepseek" ? "deepseek-asr" : model;
      if (deps.book && result.seconds && Number.isFinite(result.seconds) && botId && threadId) {
        deps.book({ seconds: result.seconds, ...(bookedModel ? { model: bookedModel } : {}), botId, threadId });
      }
      res.setHeader("cache-control", "no-store");
      return json(res, 200, result);
    } catch (error) {
      const failure = (error as { failure?: { kind: string; topupUrl?: string; needed?: unknown; capability?: string } } | null)?.failure;
      return json(res, 502, {
        error: error instanceof Error ? error.message : "转写失败",
        ...(failure ? { failure: failure.kind } : {}),
        ...(failure?.topupUrl ? { topup_url: failure.topupUrl } : {}),
        ...(failure?.needed ? { needed: failure.needed } : {}),
        ...(failure?.capability ? { capability: failure.capability } : {}),
      });
    }
  };
}
