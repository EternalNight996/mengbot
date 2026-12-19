import { useState } from "react";
import { Loader2, Plus, RotateCw, Trash2 } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { rechargeUrl } from "../../shared/account-endpoints.mjs";
import { t } from "@/lib/i18n";
import { keySaved } from "@/lib/product-events";
import { addedServers } from "@/lib/openai-compat-endpoints";
import { cn } from "@/lib/cn";
import { KEY_FIELD } from "./keys/KeyRow";
import { Select } from "./Select";

export function modelIds(text: string): string[] {
  return [...new Set(text.split(/[,，、\s]+/).map((id) => id.trim()).filter(Boolean))];
}

const INPUT = cn(KEY_FIELD, "font-sans");
/** A slow computer can take minutes before a local model's first words, so the wait is the person's call. */
export const REPLY_WAIT_CHOICES = [5, 10, 20, 30, 60] as const;
const ICON_BUTTON = "ui-icon-button shrink-0 hover:text-ink";
/** Google's Gemini API speaks the OpenAI protocol here; the key comes from Google AI Studio. */
export const GEMINI_PRESET = { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai" } as const;

/** One-click Chinese vendors. The URL and models are seeds: opening the account asks the vendor's own /models for
 * the real list, and what it answers wins. A vendor with no public gateway keeps an empty URL for the person to fill. */
/** Every vendor carries the model-list endpoint its own docs publish. These are wired from the docs, not checked
 * against a live key yet: a vendor that renames or protects it is a settings change, never a code change. */
/** What a vendor is, so the list reads like a catalog rather than a bag of buttons. */
export type VendorKind = "model" | "cloud" | "aggregator" | "subscription";
export const VENDOR_KIND_LABEL: Record<VendorKind, string> = {
  model: "模型厂商",
  cloud: "云平台",
  aggregator: "聚合网关",
  subscription: "订阅",
};
export interface DomesticPreset {
  name: string;
  url: string;
  models: string;
  /** Same account models not seeded as chat choices (pictures, clips, or chat models this account has not
   * opened): shown in the hint only, never selectable — picking an unopened one would answer 404. */
  alsoOffers?: string;
  /** Why the `alsoOffers` models are not selectable yet, in the hint: unopened, vision-only, or waiting on a probe. */
  alsoOffersNote?: string;
  modelsUrl: string;
  /** A personal subscription, not pay-as-you-go: opt-in only, and never for bots or automation. */
  plan?: true;
  kind: VendorKind;
  /** The company mark: a short label on the vendor's own colour, used where no brand SVG ships in the build. */
  brand: { label: string; color: string };
  /** At least one model can be used without paying (a free model, a free quota, or a limited-time 0-credit offer),
   * so the list can be filtered down to the vendors a person can try today. */
  free?: boolean;
  /** Exactly what is free, in the vendor's own words — the badge alone would promise too much. */
  freeNote?: string;
  /** When the seeded model (or the endpoint) landed, so an entry nobody refreshed is visible as such. */
  since?: string;
  /** A price we could read off the vendor's own price list; absent means nobody verified one — the link says where. */
  price?: string;
  /** The vendor's own price list, opened from the row. */
  pricingUrl?: string;
  /** A health endpoint the gateway answers without a key, so its row can prove it is up. */
  healthUrl?: string;
  /** The wire protocols the endpoint speaks, when it is more than plain OpenAI compatibility. */
  protocols?: string;
  /** Shown above the rest: the aggregate gateway and the vendors we can vouch for end to end. */
  recommended?: boolean;
  /** The day this row's URL / models / price link were last checked against the vendor's docs. */
  verified?: string;
  /** What we actually exercised against the live endpoint, so a row cannot claim more than it proved. */
  verifiedCaps?: readonly string[];
}
/** 国内优先：聚合网关打头，接着是主推的五家，其余按需排后；顺序即界面顺序。 */
export const DOMESTIC_PRESETS: readonly DomesticPreset[] = [
  // MengBot 自己的聚合网关：一个 Key 打通混元/DeepSeek/Kimi/GLM 等 138 个模型，别名以 mengbot- 开头。
  // 端点约定：对话 POST {base}/chat/completions，模型 GET {base}/models，健康 GET https://apikey.mengbot.com.cn/health。
  { name: "MengBot 聚合（MengBot Aggregate）", url: "https://apikey.mengbot.com.cn/api/v1", models: "mengbot-deepseek-flash,mengbot-hunyuan,mengbot-deepseek-pro,mengbot-hunyuan-flash", modelsUrl: "https://apikey.mengbot.com.cn/api/v1/models", healthUrl: "https://apikey.mengbot.com.cn/health", kind: "aggregator", brand: { label: "MB", color: "#2A1B4A" }, recommended: true, protocols: "OpenAI Chat（流式 / tools）+ Responses + Anthropic Messages", verifiedCaps: ["models", "chat", "stream", "tools", "responses", "messages", "health"], pricingUrl: rechargeUrl(), verified: "2026-11-21" },
  { name: "深度求索（DeepSeek）", url: "https://api.deepseek.com/v1", models: "deepseek-v4.1-flash,deepseek-v4-pro", modelsUrl: "https://api.deepseek.com/models", kind: "model", brand: { label: "DS", color: "#4d6bfe" }, recommended: true, pricingUrl: "https://api-docs.deepseek.com/quick_start/pricing", verified: "2026-11-21" },
  { name: "月之暗面（Kimi）", url: "https://api.moonshot.cn/v1", models: "kimi-k3.1-pro,kimi-k3,kimi-k2.7-code", modelsUrl: "https://api.moonshot.cn/v1/models", kind: "model", brand: { label: "KM", color: "#6b4dff" }, recommended: true, pricingUrl: "https://platform.moonshot.cn/docs/pricing/chat", verified: "2026-11-21" },
  { name: "阿里百炼（Alibaba Qwen）", url: "https://dashscope.aliyuncs.com/compatible-mode/v1", models: "qwen3.8-flash,qwen3.8-plus", modelsUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/models", kind: "cloud", brand: { label: "QW", color: "#6b4dff" }, recommended: true, free: true, freeNote: "新用户每个模型 100 万 tokens 免费额度（限期）", pricingUrl: "https://help.aliyun.com/zh/model-studio/models", verified: "2026-11-21" },
  { name: "腾讯 TokenHub（Tencent TokenHub）", url: "https://tokenhub.tencentmaas.com/v1", models: "hy3,hy4-preview", modelsUrl: "https://tokenhub.tencentmaas.com/v1/models", kind: "cloud", brand: { label: "TH", color: "#0052d9" }, recommended: true, free: true, freeNote: "hunyuan-lite 免费；新用户有体验额度", pricingUrl: "https://cloud.tencent.com/document/product/1729/97731", verified: "2026-11-21" },
  // A personal subscription, not a pay-as-you-go API: opt-in only, and never for bots or automation.
  { name: "腾讯 Token Plan 个人订阅（Tencent Token Plan）", url: "https://tokenhub.tencentmaas.com/plan/v3", models: "hy3,hy4-preview", modelsUrl: "https://tokenhub.tencentmaas.com/plan/v3/models", kind: "subscription", brand: { label: "TP", color: "#0052d9" }, plan: true, pricingUrl: "https://cloud.tencent.com/document/product/1729/97731", verified: "2026-11-21" },
  { name: "小米（Xiaomi MiMo）", url: "https://api.xiaomimimo.com/v1", models: "mimo-v2.6-pro,mimo-v2.6-flash", modelsUrl: "https://api.xiaomimimo.com/v1/models", kind: "model", brand: { label: "MI", color: "#ff6900" }, pricingUrl: "https://platform.xiaomimimo.com/", verified: "2026-11-21" },
  { name: "智谱 AI（Zhipu GLM）", url: "https://open.bigmodel.cn/api/paas/v4", models: "glm-5.3,glm-5.3-flash", modelsUrl: "https://open.bigmodel.cn/api/paas/v4/models", kind: "model", brand: { label: "ZP", color: "#1e6fd9" }, free: true, freeNote: "GLM-5.3-Flash / GLM-4.5-Flash 免费", pricingUrl: "https://open.bigmodel.cn/pricing", verified: "2026-11-21" },
  // 字节跳动只有一个 OpenAI 兼容网关（火山引擎 · 火山方舟），豆包/Doubao 与托管的 DeepSeek、Kimi 都在同一个 /api/v3 下。
  // 模型 ID 来源：GET https://ark.cn-beijing.volces.com/api/v3/models，2026-11-25 13:15 返回 55 个 ID。
  // 2026-11-25 14:04 真 key 探针：只开通了 3 个对话模型（261017 / economy-261017 / 260910，均 200），
  // 其余对话模型调用返回 404 ModelNotOpen，选了会直接 404，所以这里只种子化这 3 个；未开通的仅陈列在 alsoOffers（不可选）。
  // 主用在前：deepseek-v4-1-flash-261017 → deepseek-v4-1-flash-economy-261017 → deepseek-v4-1-flash-260910。
  // alsoOffers：4 个账号未开通的对话模型（选了会 404；doubao-seed-2-1-pro-260915 是视觉理解/图片输入模型）、
  // 未实测 200 的智能路由 doubao-smart-router-250928（江野 2026-11-25 14:10 验收报告未覆盖，按未验证处理，不进种子），
  // 以及图片/视频 doubao-seedream-5-0-260128 / -5-0-pro-260628 / -5-0-flash-260915 / -5-5-261028，
  // doubao-seedance-2-5-260628 / -2-5-flash-261115。
  { name: "火山引擎 · 火山方舟（Volcengine Ark / 豆包）", url: "https://ark.cn-beijing.volces.com/api/v3", models: "deepseek-v4-1-flash-261017,deepseek-v4-1-flash-economy-261017,deepseek-v4-1-flash-260910", alsoOffers: "deepseek-v4-flash-ga-260731,deepseek-v4-pro-ga-260813,doubao-seed-2-1-pro-260915,doubao-seed-2-1-turbo-260628,doubao-smart-router-250928,doubao-seedream-5-0-260128,doubao-seedream-5-0-pro-260628,doubao-seedream-5-0-flash-260915,doubao-seedream-5-5-261028,doubao-seedance-2-5-260628,doubao-seedance-2-5-flash-261115", alsoOffersNote: "doubao-seed-2-1-pro-260915 为视觉理解（图片输入）模型；doubao-smart-router-250928 为智能路由。两者都未开通或未实测 200，开通前不可选。", modelsUrl: "https://ark.cn-beijing.volces.com/api/v3/models", kind: "cloud", brand: { label: "VE", color: "#325ab4" }, recommended: true, free: true, freeNote: "新模型首次开通通常送 50 万 tokens 免费额度（以控制台为准）", since: "2026-10 · DeepSeek-V4.1-Flash 1017", pricingUrl: "https://docs.volcengine.com/docs/ark/model-pricing?lang=zh", verified: "2026-11-25" },
  { name: "百度千帆（Baidu ERNIE）", url: "https://qianfan.baidubce.com/v2", models: "ernie-4.5-turbo-128k", modelsUrl: "https://qianfan.baidubce.com/v2/models", kind: "cloud", brand: { label: "BD", color: "#2932e1" }, free: true, freeNote: "ERNIE Speed / Lite 免费", pricingUrl: "https://cloud.baidu.com/doc/WENXINWORKSHOP/s/hlrk4akp7", verified: "2026-11-21" },
  { name: "MiniMax（MiniMax）", url: "https://api.minimax.chat/v1", models: "minimax-m3.1-flash,minimax-m3", modelsUrl: "https://api.minimax.chat/v1/models", kind: "model", brand: { label: "MM", color: "#e8590c" }, pricingUrl: "https://platform.minimaxi.com/document/Price", verified: "2026-11-21" },
  { name: "硅基流动（SiliconFlow）", url: "https://api.siliconflow.cn/v1", models: "deepseek-ai/DeepSeek-V3", modelsUrl: "https://api.siliconflow.cn/v1/models", kind: "cloud", brand: { label: "SF", color: "#7048e8" }, free: true, freeNote: "部分开源模型免费（如 Qwen2.5-7B-Instruct）", pricingUrl: "https://siliconflow.cn/pricing", verified: "2026-11-21" },
  { name: "阶跃星辰（StepFun）", url: "https://api.stepfun.com/v1", models: "step-5-preview", modelsUrl: "https://api.stepfun.com/v1/models", kind: "model", brand: { label: "JT", color: "#0ea5e9" }, verified: "2026-11-21" },
  { name: "商汤日日新（SenseNova）", url: "https://token.sensenova.cn/v1", models: "sensenova-6.8-flash-lite", modelsUrl: "https://token.sensenova.cn/v1/models", kind: "cloud", brand: { label: "ST", color: "#d97706" }, verified: "2026-11-21" },
  { name: "魔搭（ModelScope）", url: "https://api-inference.modelscope.cn/v1", models: "Qwen/Qwen3-235B-A22B-Instruct-2507", modelsUrl: "https://api-inference.modelscope.cn/v1/models", kind: "cloud", brand: { label: "MS", color: "#6366f1" }, free: true, freeNote: "社区模型有免费推理额度", pricingUrl: "https://modelscope.cn/docs/model-service/API-Inference/intro", verified: "2026-11-21" },
  { name: "七牛云（Qiniu）", url: "https://api.qnaigc.com/v1", models: "deepseek-v3.1", modelsUrl: "https://api.qnaigc.com/v1/models", kind: "cloud", brand: { label: "QN", color: "#00a4ff" }, pricingUrl: "https://developer.qiniu.com/aitokenapi", verified: "2026-11-21" },
  { name: "讯飞星火（iFlytek Spark）", url: "https://spark-api-open.xf-yun.com/v1", models: "4.0Ultra", modelsUrl: "https://spark-api-open.xf-yun.com/v1/models", kind: "cloud", brand: { label: "XF", color: "#1677ff" }, free: true, freeNote: "Spark Lite 免费", verified: "2026-11-21" },
  // 模思智能（上海创智学院 + 复旦 OpenMOSS）的 MOSS API：文档在 platform.moss.cn，网关是 api.mosi.cn。
  // 同时兼容 OpenAI Chat Completions / Responses 与 Anthropic Messages 三种协议。
  { name: "模思智能 MOSS（MOSS API）", url: "https://api.mosi.cn/v1", models: "nex-n2.6,moss-vl-1.0,moss-live-1.0", modelsUrl: "https://api.mosi.cn/v1/models", kind: "model", brand: { label: "MOSS", color: "#00b96b" }, recommended: true, free: true, freeNote: "4 个模型限时 0 积分（nex-n2.6 / moss-vl-1.0 / moss-vl-realtime-1.0 / moss-live-1.0）", since: "2026-11 · Nex-N2.6", pricingUrl: "https://platform.moss.cn/docs/models", protocols: "OpenAI Chat / Responses / Anthropic", verified: "2026-11-21" },
  { name: "派欧云（PPIO）", url: "https://api.ppinfra.com/v3/openai", models: "deepseek/deepseek-v4.1-flash,qwen/qwen3.8-flash", modelsUrl: "https://api.ppinfra.com/v3/openai/models", kind: "cloud", brand: { label: "PP", color: "#0f766e" }, free: true, freeNote: "部分模型有免费额度（以控制台为准）", pricingUrl: "https://ppio.com/pricing", verified: "2026-11-21" },
  { name: "百川智能（Baichuan）", url: "https://api.baichuan-ai.com/v1", models: "Baichuan4-Turbo", modelsUrl: "https://api.baichuan-ai.com/v1/models", kind: "model", brand: { label: "BC", color: "#b45309" }, verified: "2026-11-21" },
  { name: "WorkBuddy（WorkBuddy）", url: "", models: "workbuddy-chat", modelsUrl: "", kind: "cloud", brand: { label: "WB", color: "#8b5cf6" }, verified: "2026-11-21" },
];

/** How many vendors a person can try without paying: the filter's own count, so the two numbers always agree. */
const FREE_PRESET_COUNT = DOMESTIC_PRESETS.filter((preset) => preset.free).length;

/** What a preset's tooltip says: what is free, when the seed landed, and which models it will try first. */
export function presetHint(preset: DomesticPreset): string {
  return [
    preset.since ? `发布：${preset.since}` : "",
    preset.free ? `免费：${preset.freeNote ?? "有免费额度"}` : "",
    preset.models ? `模型：${preset.models}` : "",
    preset.alsoOffers ? `同账号另有：${preset.alsoOffers}` : "",
    preset.alsoOffersNote ? `说明：${preset.alsoOffersNote}` : "",
  ].filter(Boolean).join(" · ");
}

const saveReplyWait = (instanceId: string, minutes: number | null): Promise<{ instances?: unknown }> =>
  api(`/api/instances/${encodeURIComponent(instanceId)}`, { method: "PATCH", body: JSON.stringify({ replyWaitMinutes: minutes }) });

function ReplyWaitSelect({ server, disabled, onPick }: { server: InstanceInfo; disabled: boolean; onPick: (minutes: number | null) => void }) {
  return (
    <Select
      size="sm"
      className="shrink-0"
      value={server.replyWaitMinutes ?? ""}
      onChange={(event) => onPick(event.target.value ? Number(event.target.value) : null)}
      disabled={disabled}
      aria-label={t("apiInstances.replyWaitFor", { name: server.displayName })}
      title={t("apiInstances.replyWaitHint")}
    >
      <option value="">{t("apiInstances.replyWaitDefault")}</option>
      {[...new Set([...REPLY_WAIT_CHOICES, ...(server.replyWaitMinutes ? [server.replyWaitMinutes] : [])])].sort((a, b) => a - b).map((minutes) => (
        <option key={minutes} value={minutes}>{t("apiInstances.replyWaitMinutes", { minutes: String(minutes) })}</option>
      ))}
    </Select>
  );
}

/** The built-in server whose base URL is set above, often a local Ollama: the same wait as an added server. */
export function BuiltInReplyWait() {
  const { state, dispatch, refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const server = state.instances.find((instance) => instance.instanceId === "openaiCompat" && instance.driverKind === "openai-compat");
  if (!server || !state.config?.openaiCompat?.url) return null;
  const pick = (minutes: number | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    void saveReplyWait(server.instanceId, minutes)
      .then(async ({ instances }) => {
        if (Array.isArray(instances)) dispatch({ type: "instances", instances: instances as InstanceInfo[] });
        else await refreshInstances({ reportErrors: true });
      })
      .catch((e: Error) => setError(e.message || t("apiInstances.failed")))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-1">
      <ReplyWaitSelect server={server} disabled={busy} onPick={pick} />
      <p className="text-[12px] leading-4 text-ink-secondary">{t("apiInstances.replyWaitHint")}</p>
      {error && <div role="alert" className="text-[12px] leading-4 text-danger">{error}</div>}
    </div>
  );
}

export function OtherOpenAiCompatServers() {
  const { state } = useStore();
  return <AddedServers servers={addedServers(state.instances)} />;
}

export function CustomOpenAiCompatServers({ servers, list = true }: { servers: Array<InstanceInfo & { url?: string }>; list?: boolean }) {
  return <AddedServers servers={servers} presets={false} list={list} />;
}

function AddedServers({ servers, presets = true, list = true }: { servers: Array<InstanceInfo & { url?: string }>; presets?: boolean; list?: boolean }) {
  const { dispatch, refreshInstances } = useStore();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [modelsUrl, setModelsUrl] = useState("");
  const [planAck, setPlanAck] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [busy, setBusy] = useState<"add" | "other" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A plan subscription is opt-in: its terms have to be acknowledged before Add can be pressed.
  const planSelected = DOMESTIC_PRESETS.find((preset) => (preset as { plan?: true }).plan === true && preset.url === url.trim()) !== undefined;
  const ready = Boolean(name.trim() && url.trim() && key.trim() && (!planSelected || planAck));

  const run = (kind: "add" | "other", request: () => Promise<{ instances?: unknown }>, onDone?: () => void) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    void request()
      .then(async ({ instances }) => {
        if (Array.isArray(instances)) dispatch({ type: "instances", instances: instances as InstanceInfo[] });
        else await refreshInstances({ reportErrors: true });
        onDone?.();
      })
      .catch((e: Error) => setError(e.message || t("apiInstances.failed")))
      .finally(() => setBusy(null));
  };

  const add = () => ready && run(
    "add",
    () => api("/api/instances/openai-compat", {
      method: "POST",
      body: JSON.stringify({
        displayName: name.trim(), url: url.trim(), key: key.trim(),
        ...(modelIds(models).length ? { seedModels: modelIds(models) } : {}),
        ...(modelsUrl.trim() ? { modelsUrl: modelsUrl.trim() } : {}),
      }),
    }).then(
      (added) => { keySaved("custom_endpoint", "settings", "unverified"); return added; },
      (cause: unknown) => { keySaved("custom_endpoint", "settings", "error"); throw cause; },
    ),
    () => { setName(""); setUrl(""); setKey(""); setModels(""); setModelsUrl(""); },
  );

  return (
    <div data-api-keys-other>
      {list && <>
      <div className="mb-0.5 text-[13px] leading-[18px] text-ink">{t("apiInstances.vendorsTitle")}</div>
      <p className="mb-2 text-[12px] leading-4 text-ink-secondary">{t("apiInstances.subtitle")}</p>
      {servers.length === 0 && <p className="text-[12px] leading-4 text-ink-secondary">{t("apiInstances.empty")}</p>}
      {servers.map((server) => (
        <div key={server.instanceId} className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-hairline/60 bg-inset px-3 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] text-ink">{server.displayName}</div>
            {server.url && <div className="truncate font-mono text-[11px] text-ink-secondary">{server.url}</div>}
          </div>
          <ReplyWaitSelect
            server={server}
            disabled={busy !== null}
            onPick={(minutes) => run("other", () => saveReplyWait(server.instanceId, minutes))}
          />
          <button
            type="button"
            onClick={() => run("other", () => api(`/api/instances/${encodeURIComponent(server.instanceId)}/refresh-models`, { method: "POST" }))}
            disabled={busy !== null}
            aria-label={t("apiInstances.refreshModels", { name: server.displayName })}
            title={t("apiInstances.refreshModels", { name: server.displayName })}
            className={ICON_BUTTON}
          >
            <RotateCw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => run("other", () => api(`/api/instances/${encodeURIComponent(server.instanceId)}`, { method: "DELETE" }))}
            disabled={busy !== null}
            aria-label={t("apiInstances.remove", { name: server.displayName })}
            title={t("apiInstances.remove", { name: server.displayName })}
            className={`${ICON_BUTTON} hover:bg-danger/10 hover:text-danger`}
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>
      ))}
      </>}
      <div className="mt-2 flex flex-col gap-1.5">
        {presets && <>
        <div data-preset-filter className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFreeOnly(false)}
            aria-pressed={!freeOnly}
            className={cn("ui-button", !freeOnly && "ring-1 ring-accent/50")}
          >
            全部 {DOMESTIC_PRESETS.length}
          </button>
          <button
            type="button"
            onClick={() => setFreeOnly(true)}
            aria-pressed={freeOnly}
            className={cn("ui-button", freeOnly && "ring-1 ring-accent/50")}
          >
            免费 {FREE_PRESET_COUNT}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(freeOnly ? DOMESTIC_PRESETS.filter((preset) => preset.free) : DOMESTIC_PRESETS).map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => { setName(preset.name); setUrl(preset.url); setModels(preset.models); setModelsUrl(preset.modelsUrl); setPlanAck(false); }}
              disabled={busy !== null}
              title={presetHint(preset)}
              data-preset-free={preset.free ? "" : undefined}
              className="ui-button"
            >
              {preset.name}
              {preset.free && <span aria-hidden="true" className="ms-1 rounded bg-success/15 px-1 text-[10px] font-normal leading-4 text-success">免费</span>}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => { setName(GEMINI_PRESET.name); setUrl(GEMINI_PRESET.url); }}
          disabled={busy !== null}
          className="ui-button self-start"
        >
          {t("apiInstances.geminiPreset")}
        </button>
        {url.trim() === GEMINI_PRESET.url && <p className="text-[12px] leading-4 text-ink-secondary">{t("apiInstances.geminiKeyHint")}</p>}
        </>}
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("apiInstances.name")} aria-label={t("apiInstances.name")}
          spellCheck={false} disabled={busy !== null} className={INPUT} />
        <input type="url" value={url} onChange={(e) => { setUrl(e.target.value); setPlanAck(false); }} placeholder="https://api.example.com/v1" aria-label={t("apiInstances.url")}
          spellCheck={false} disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("apiInstances.key")} aria-label={t("apiInstances.key")}
          autoComplete="off" disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <input value={models} onChange={(e) => setModels(e.target.value)} placeholder={t("apiInstances.models")} aria-label={t("apiInstances.models")}
          spellCheck={false} disabled={busy !== null} className={cn(INPUT, "font-mono")} />
        <p className="text-[12px] leading-4 text-ink-secondary">{t("apiInstances.modelsHint")}</p>
        {planSelected && (
          <label data-plan-ack className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-[12px] leading-relaxed text-ink-secondary">
            <input type="checkbox" checked={planAck} onChange={(e) => setPlanAck(e.target.checked)} disabled={busy !== null} className="mt-0.5" />
            <span>{t("apiInstances.planAck")}</span>
          </label>
        )}
        {planSelected && <p className="text-[12px] leading-4 text-warning">{t("apiInstances.planWarning")}</p>}
        <button
          type="button"
          onClick={add}
          disabled={busy !== null || !ready}
          className="ui-button self-start"
        >
          {busy === "add" ? <Loader2 size={12} aria-hidden="true" className="animate-spin" /> : <Plus size={12} aria-hidden="true" />}
          {busy === "add" ? t("apiInstances.adding") : t("apiInstances.add")}
        </button>
      </div>
      {error && <div className="mt-1 text-[12px] text-danger">{error}</div>}
    </div>
  );
}

export const LM_STUDIO_PLACEHOLDER_KEY = "lm-studio";

export function lmStudioBaseUrl(port: string): string | null {
  const text = port.trim();
  if (!/^[1-9]\d{0,4}$/.test(text)) return null;
  const value = Number(text);
  if (value > 65535) return null;
  return `http://127.0.0.1:${value}/v1`;
}

export function LmStudioServer({ heading = true }: { heading?: boolean } = {}) {
  const { state, dispatch, refreshInstances } = useStore();
  const added = addedServers(state.instances);
  const [port, setPort] = useState("1234");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = lmStudioBaseUrl(port);
  const present = Boolean(url && added.some((server) => server.url === url));

  const add = () => {
    if (busy || !url || present) return;
    setBusy(true);
    setError(null);
    void api("/api/instances/openai-compat", {
      method: "POST",
      body: JSON.stringify({
        displayName: "LM Studio",
        url,
        key: token.trim() || LM_STUDIO_PLACEHOLDER_KEY,
        catalog: "lmstudio",
      }),
    }).then(
      async (created) => {
        keySaved("custom_endpoint", "settings", "unverified");
        if (Array.isArray(created.instances)) dispatch({ type: "instances", instances: created.instances as InstanceInfo[] });
        else await refreshInstances({ reportErrors: true });
        setToken("");
      },
      (cause: unknown) => {
        keySaved("custom_endpoint", "settings", "error");
        setError(cause instanceof Error && cause.message ? cause.message : t("apiInstances.failed"));
      },
    ).finally(() => setBusy(false));
  };

  return (
    <div className={cn(heading && "rounded-lg border border-hairline/40 bg-inset px-3 py-2")}>
      {heading && <div className="text-[13px] text-ink">{t("lmStudio.title")}</div>}
      <p className={cn("text-[12px] leading-4 text-ink-secondary", heading && "mt-1")}>{t("lmStudio.desc")}</p>
      <div className="mt-2 flex flex-col gap-1.5">
        <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
          {t("lmStudio.port")}
          <input
            inputMode="numeric"
            value={port}
            onChange={(event) => setPort(event.target.value)}
            aria-label={t("lmStudio.port")}
            spellCheck={false}
            disabled={busy}
            className={cn(INPUT, "font-mono")}
          />
        </label>
        <input
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder={t("lmStudio.token")}
          aria-label={t("lmStudio.token")}
          autoComplete="off"
          disabled={busy}
          className={cn(INPUT, "font-mono")}
        />
        <p className="text-[12px] leading-4 text-ink-secondary">{t("lmStudio.tokenHint")}</p>
        {url && <p className="truncate font-mono text-[12px] leading-4 text-ink-secondary">{url}</p>}
        <button
          type="button"
          onClick={add}
          disabled={busy || !url || present}
          className="ui-button self-start"
        >
          {busy ? <Loader2 size={12} aria-hidden="true" className="animate-spin" /> : <Plus size={12} aria-hidden="true" />}
          {busy ? t("lmStudio.adding") : t("lmStudio.add")}
        </button>
        {present && <p className="text-[12px] text-ink-secondary">{t("lmStudio.added")}</p>}
      </div>
      {error && <div className="mt-1 text-[12px] text-danger">{error}</div>}
    </div>
  );
}
