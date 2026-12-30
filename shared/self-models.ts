// Read-only unified catalogue of models the person configured themselves. Shared by the server projection and UI;
// contains identifiers and non-secret readiness metadata only. Never put credentials, endpoints or account emails here.

export const AI_SELF_MODEL_TYPES = ["chat", "image", "video", "tts", "asr", "realtime", "decision"] as const;
export type AiSelfModelType = (typeof AI_SELF_MODEL_TYPES)[number];

/** Where a record comes from: a generic provider instance or a purpose-built native adapter. */
export type SelfModelSource = "instance" | "native-adapter";
/** declared = explicit person override; adapter = adapter default or native capability; legacy = pre-modelTypes instance. */
export type SelfModelTypeSource = "declared" | "adapter" | "legacy";

/** Small, bounded, non-secret annotations a UI may show as badges. Never extend with keys, URLs, emails or tokens. */
export interface SelfModelMeta {
  /** TTS voice id/name when one is configured (not a credential). */
  voice?: string;
  /** Number of voices when an adapter can report one without network access. */
  voicesCount?: number;
  /** True for an arbitrary/custom endpoint (e.g. imageGen.provider="custom"). */
  custom?: boolean;
  /** True when the model/provider was explicitly switched off in configuration. */
  disabled?: boolean;
}

export interface SelfModelRecord {
  /** Stable unique registry id. Instances reuse the route id (`own:<instanceId>/<model>`); native adapters use
   *  `adapter:<type>:<provider>:<upstreamModel>`, so equal upstream names on different providers never collide. */
  id: string;
  /** Always "self": these are the person's own configured models, never MengBot aggregate offers. */
  scope: "self";
  /** Groups records that share one configured connection: `instance:<instanceId>` or `adapter:<provider>`. */
  connectionId: string;
  providerId: string;
  providerLabel: string;
  source: SelfModelSource;
  upstreamModel: string;
  displayName: string;
  type: AiSelfModelType;
  typeSource: SelfModelTypeSource;
  /** Types this connection can actually execute. Instance: provider capabilities; native adapter: fixed `[type]`. */
  allowedTypes: AiSelfModelType[];
  /** Whether Settings/API may change the declared type of this record (typed generic instances only). */
  typeEditable: boolean;
  /** Existing id usable by ai.caps fixed selections / pins. May repeat across records (e.g. native `own:<model>`). */
  routeId: string;
  /** Type can be executed by this connection; independent of credentials or on/off switches. */
  routable: boolean;
  /** Switched on in configuration (provider, model and hidden state considered). */
  enabled: boolean;
  /** Enabled + routable + credentials/voice/status actually usable now. Never means selected. */
  ready: boolean;
  /** User-readable, non-sensitive reason when not routable or not ready. */
  reason?: string;
  /** Driver/protocol or provider identifier when known (instance driver, tts/asr/live/decider provider, image provider,
   *  video protocol). */
  protocol?: string;
  /** Existing key in modelTypes/typedModels for instance models (same as upstreamModel). */
  modelKey?: string;
  /** Explicit modelTypes declaration, only when the person declared this model's type. */
  declaredType?: string;
  meta?: SelfModelMeta;
}

export interface SelfModelRegistry {
  version: 1;
  /** ISO-8601 timestamp when this snapshot was built. */
  generatedAt: string;
  /** Deterministically sorted: type order of AI_SELF_MODEL_TYPES, then source (instance first), providerId, id. */
  models: SelfModelRecord[];
  /** Number of records of each type (including switched-off / unready configured records). All keys present. */
  counts: Record<AiSelfModelType, number>;
  /** Subset of counts whose records are ready (enabled + routable + credentials/voice ready). */
  readyCounts: Record<AiSelfModelType, number>;
}
