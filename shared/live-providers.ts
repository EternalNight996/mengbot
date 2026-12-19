/** The China-hosted realtime voice models a Live call can run on instead of OpenAI.
 *
 * A domestic provider speaks a WebSocket protocol of its own, so a call on one
 * streams microphone audio to the provider from this app and plays the audio it
 * sends back: nothing is relayed through a third party, and the provider key
 * never leaves the server that saved it.
 *
 * Endpoints and model ids are the vendors' published defaults and stay editable
 * in Settings -> API keys -> Voice and calls: a vendor that renames an address
 * is a settings change, not a code change. An empty default means "fill in from
 * the vendor's own docs", never "no support". */

export type DomesticLiveProviderId = "mengbot" | "moss" | "dashscope" | "zhipu" | "minimax" | "volcengine" | "xfyun";

/** "openai-ws": the vendor accepts the OpenAI Realtime WebSocket event names
 * (session.update / input_audio_buffer.append / response.audio.delta).
 * "moss": MOSS-Live's own attach_session / mic_state / playback protocol. */
export type DomesticLiveProtocol = "openai-ws" | "moss";

export interface DomesticLiveProvider {
  readonly id: DomesticLiveProviderId;
  /** The vendor's product name, never translated. */
  readonly name: string;
  readonly protocol: DomesticLiveProtocol;
  /** The published default endpoint; "" when it must be filled in by hand. */
  readonly endpoint: string;
  /** The published default model id; "" when it must be filled in by hand. */
  readonly model: string;
  readonly docsUrl: string;
  /** Microphone audio the vendor expects, and the audio it sends back. */
  readonly inputRate: number;
  readonly outputRate: number;
  /** Voices the vendor publishes, when it publishes a fixed list. */
  readonly voices: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  /** Why this build cannot open this provider's calls yet; absent when it can. */
  readonly unavailable?: string;
}

export const DOMESTIC_LIVE_PROVIDERS: readonly DomesticLiveProvider[] = [
  {
    // Our own gateway, one key for every capability. Its catalogue names the model under `openai-ws`, but the relay
    // behind moss-vl-realtime-1.0 is engine "moss" (protocol moss-live): it forwards MOSS frames as they are, so the
    // client speaks MOSS directly — attach_session first, then binary PCM and {action,data} events. Sending an OpenAI
    // session.update to it is refused with "Invalid attach request".
    id: "mengbot",
    name: "MengBot 聚合实时语音",
    protocol: "moss",
    endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime",
    model: "moss-vl-realtime-1.0",
    docsUrl: "https://mengbot.com.cn/docs/capabilities",
    inputRate: 16_000,
    // MOSS standard profile downlinks PCM16 at 48 kHz (the same as the direct MOSS provider). Declaring 24 kHz made
    // the browser replay 48 kHz speech at half speed, which is what made the voice sound wrong.
    outputRate: 48_000,
    // MOSS built-in voices (ids from its voice list). The first one is the default: a warm female voice, switched on
    // with change_voice as soon as the session is attached. Both names are needed for the settings dropdown.
    voices: [
      { id: "6c3152b1-1d4f-4e49-ade3-09f447712fec", label: "暖暖（女声）" },
      { id: "6cc93520-3207-4f7a-bca9-2d560b9c306b", label: "沐沐（男声）" },
    ],
  },
  {
    id: "moss",
    name: "MOSS-Live",
    protocol: "moss",
    endpoint: "wss://api.mosi.cn/v1/realtime",
    model: "moss-live-1.0",
    docsUrl: "https://platform.moss.cn/docs/scenarios/moss-live/",
    inputRate: 16_000,
    outputRate: 48_000,
    voices: [{ id: "moss-live-1.0", label: "MOSS-Live 1.0" }],
  },
  {
    id: "dashscope",
    name: "通义 Qwen-Omni Realtime",
    protocol: "openai-ws",
    endpoint: "wss://dashscope.aliyuncs.com/api-ws/v1/realtime",
    model: "qwen3-omni-flash-realtime",
    docsUrl: "https://help.aliyun.com/zh/model-studio/qwen-omni-realtime",
    inputRate: 16_000,
    outputRate: 24_000,
    voices: [
      { id: "Cherry", label: "Cherry" },
      { id: "Serena", label: "Serena" },
      { id: "Ethan", label: "Ethan" },
      { id: "Chelsie", label: "Chelsie" },
      { id: "Nofish", label: "Nofish" },
    ],
  },
  {
    id: "zhipu",
    name: "智谱 GLM-Realtime",
    protocol: "openai-ws",
    endpoint: "wss://open.bigmodel.cn/api/paas/v4/realtime",
    model: "glm-realtime",
    docsUrl: "https://docs.bigmodel.cn/cn/guide/models/realtime",
    inputRate: 16_000,
    outputRate: 24_000,
    voices: [{ id: "female", label: "女声" }, { id: "male", label: "男声" }],
  },
  {
    id: "minimax",
    name: "MiniMax 实时语音",
    protocol: "openai-ws",
    endpoint: "wss://api.minimaxi.com/ws/v1/realtime",
    model: "",
    docsUrl: "https://platform.minimaxi.com/document/realtime",
    inputRate: 16_000,
    outputRate: 24_000,
    voices: [],
  },
  {
    // ByteDance's realtime dialogue is its own binary protocol (App ID + Access Token + X-Api-Resource-Id, event-coded
    // frames, gzip JSON payloads) rather than the OpenAI event stream, so it needs a protocol of its own here.
    id: "volcengine",
    name: "火山引擎 豆包实时语音",
    protocol: "openai-ws",
    endpoint: "wss://openspeech.bytedance.com/api/v3/realtime/dialogue",
    model: "",
    docsUrl: "https://www.volcengine.com/docs/6561/1594356",
    inputRate: 16_000,
    outputRate: 24_000,
    voices: [],
    unavailable: "豆包实时语音用 App ID + Access Token 和它自己的二进制协议，这个版本还没接；先选 MOSS-Live、通义或智谱。",
  },
  {
    id: "xfyun",
    name: "讯飞星火实时语音",
    protocol: "openai-ws",
    endpoint: "",
    model: "",
    docsUrl: "https://www.xfyun.cn/doc/spark/", 
    inputRate: 16_000,
    outputRate: 24_000,
    voices: [],
  },
] as const;

export function domesticLiveProvider(id: unknown): DomesticLiveProvider | undefined {
  return DOMESTIC_LIVE_PROVIDERS.find((provider) => provider.id === id);
}

export function isDomesticLiveProvider(id: unknown): id is DomesticLiveProviderId {
  return domesticLiveProvider(id) !== undefined;
}
