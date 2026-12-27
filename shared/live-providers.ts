/** The China-hosted realtime voice models a Live call can run on instead of OpenAI.
 *
 * A domestic provider speaks a WebSocket protocol of its own, so a call on one
 * streams microphone audio to the provider from this app and plays the audio it
 * sends back: nothing is relayed through a third party, and the provider key
 * never leaves the server that saved it.
 *
 * Endpoints and model ids are the vendors' published defaults. OpenAI-compatible
 * providers keep them editable in Settings -> API keys -> Voice and calls. A
 * native-protocol provider (`seeduplex`) is pinned to its published wire
 * contract instead: its endpoint and model id are not user-editable, because a
 * different address or model would speak a different protocol. An empty default
 * still means "fill in from the vendor's own docs", never "no support". */

export type DomesticLiveProviderId = "mengbot" | "moss" | "dashscope" | "zhipu" | "minimax" | "volcengine" | "xfyun";

/** "openai-ws": the vendor accepts the OpenAI Realtime WebSocket event names
 * (session.update / input_audio_buffer.append / response.audio.delta).
 * "moss": MOSS-Live's own attach_session / mic_state / playback protocol.
 * "seeduplex": 豆包 Seeduplex JSON events (session.create,
 * input_audio_buffer.append, response.output_audio.delta). The vendor-direct provider authenticates with
 * X-Api-Key; the MengBot aggregate reaches the same state machine through its gateway relay with a Bearer key,
 * a catalogue-declared endpoint and wire model.
 * "seed-realtime": 豆包 Doubao-Seed-Realtime-1.0 audio + camera JPEG frames on one JSON WebSocket
 * (`session.create` with `video`, `input_audio_buffer.append`, `input_image_buffer.append`). MengBot's aggregate
 * reaches it through its gateway relay with a Bearer key; the vendor-direct path speaks the same wire with X-Api-Key. */
export type DomesticLiveProtocol = "openai-ws" | "moss" | "seeduplex" | "seed-realtime" | "qwen-live";

export interface DomesticLiveProvider {
  readonly id: DomesticLiveProviderId;
  /** The vendor's product name, never translated. */
  readonly name: string;
  readonly protocol: DomesticLiveProtocol;
  /** True when the gateway's model catalogue, not this table, picks the protocol, endpoint and model per call (the MengBot aggregate). */
  readonly catalogDriven?: boolean;
  /** The published default endpoint; "" when it must be filled in by hand. For a catalog-driven provider this is the legacy MOSS fallback only. */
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
    // Our own gateway, one key for every capability. It is catalogue-driven: the live resolver reads each model's
    // declared relay (Seeduplex pure voice first, SeedRealtime for the camera transport, MOSS as the compatible
    // fallback) and this client speaks that model's own wire protocol. The protocol/endpoint/model below describe
    // only the legacy MOSS relay kept for old sessions and catalogues that predate per-model routes: moss-live
    // forwards MOSS frames as they are (attach_session first, then binary PCM and {action,data} events).
    id: "mengbot",
    name: "MengBot 聚合实时语音",
    catalogDriven: true,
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
    // 豆包 Seeduplex 全双工实时语音: a JSON text-event protocol of its own. It is NOT the OpenAI Realtime event stream,
    // NOT the legacy /api/v3/realtime/dialogue binary protocol, and NOT MengBot's MOSS relay. Auth is the 火山语音
    // 控制台 API Key in X-Api-Key — never a MOSS/MengBot token and never an Ark/Seedream key.
    // Sources: https://www.volcengine.com/docs/6561/2549732 , https://docs.volcengine.com/docs/doubao-voice/access-must-read
    // and the official duplex demos (voice ids and `rate` field; see docs/adr/0007-seeduplex-native-live.md).
    id: "volcengine",
    name: "火山引擎 豆包 Seeduplex",
    protocol: "seeduplex",
    endpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue",
    model: "1.2.6.1",
    docsUrl: "https://www.volcengine.com/docs/6561/2549732",
    inputRate: 16_000,
    outputRate: 24_000,
    // Only ids that ship as defaults in ByteDance's official duplex demos for model 1.2.6.1. The API also accepts
    // cloned voices and other TTS 2.0/3.0 voices, but this build has no verified catalogue for those, so it offers
    // only these three. Never reuse the MOSS UUID voices here.
    voices: [
      { id: "zh_female_xiaohe_jupiter_bigtts", label: "小何 2.0（女声）" },
      { id: "zh_male_xiaotian_jupiter_bigtts", label: "小天 2.0（男声）" },
      { id: "zh_female_vv_jupiter_bigtts", label: "Vivi 2.0（女声）" },
    ],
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
