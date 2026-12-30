// Explicit types a self-configured generic provider model may be assigned. Only types with a real adapter/routing
// path belong here: generic instances execute chat through their driver and realtime through the pinned-call target.
// Image / video / TTS / ASR / judge stay on their dedicated typed settings and adapters, never on generic rows.
export const AI_SELF_MODEL_TYPES = ["chat", "realtime"] as const;
export type AiSelfModelType = (typeof AI_SELF_MODEL_TYPES)[number];
export const AI_SELF_MODEL_DEFAULT_TYPE: AiSelfModelType = "chat";

export function isAiSelfModelType(value: unknown): value is AiSelfModelType {
  return typeof value === "string" && (AI_SELF_MODEL_TYPES as readonly string[]).includes(value);
}

/** Values accepted on PATCH for one model override: an explicit type, or auto/null to return to the adapter default. */
export type AiSelfModelTypePatch = AiSelfModelType | "auto" | null;
