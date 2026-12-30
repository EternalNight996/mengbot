/**
 * The unified AI settings: one takeover switch over five model capabilities, each of which may
 * stay on automatic or pin one model. Persisted in config.json (`ai`) so every client that opens
 * the workspace sees the same choices; nothing here is a secret.
 *
 * A model id is `mb:<provider model>` for the MengBot aggregate, `own:<provider model>` for a
 * model configured on the person's own account. The prefix is the source, so a migrated override
 * keeps its origin even when the model lists change.
 */
import { z } from "zod";

/** Current independently configurable slots. Historical `voice` is read-compatible only and normalized into tts/asr. */
export const AI_CAPABILITY_IDS = ["chat", "image", "video", "call", "tts", "asr", "judge"] as const;
export type AiCapabilityId = (typeof AI_CAPABILITY_IDS)[number];
/** The two speech slots split out of the historical single `voice` slot. */
export const AI_SPEECH_CAPABILITY_IDS = ["tts", "asr"] as const;
export type AiSpeechCapabilityId = (typeof AI_SPEECH_CAPABILITY_IDS)[number];
/** Legacy stored key accepted on read only; migration maps it into tts/asr. */
export const AI_LEGACY_VOICE_ID = "voice" as const;
export type AiLegacyVoiceId = typeof AI_LEGACY_VOICE_ID;
export const AI_STORED_CAPABILITY_IDS = [...AI_CAPABILITY_IDS, AI_LEGACY_VOICE_ID] as const;
export type AiStoredCapabilityId = (typeof AI_STORED_CAPABILITY_IDS)[number];

export const AI_MODES = ["auto", "fixed"] as const;
export type AiMode = (typeof AI_MODES)[number];

export const AI_REASONING_LEVELS = ["auto", "low", "medium", "high"] as const;
export type AiReasoningLevel = (typeof AI_REASONING_LEVELS)[number];

export const AI_MIGRATION_VERSION = 1;

export interface AiCapabilityChoice {
  mode: AiMode;
  /** A catalog id such as `mb:seedream-image-v5.0-flash`; absent while automatic. */
  modelId?: string;
  updatedAt?: number;
}

export interface AiAdvancedParams {
  /** 0–2; absent follows the provider. */
  temperature?: number;
  /** Context window in tokens; absent follows the model. */
  contextTokens?: number;
  reasoning?: AiReasoningLevel;
  /** Where a call may fall back, in order: `mengbot`, `own`, `error`. */
  fallbackOrder?: string[];
}

export interface AiSettings {
  /** "由 MengBot 全权接管": the five model capabilities default to the aggregate. A per-capability
   *  fixed choice is an override and survives this switch. */
  takeover?: boolean;
  /** @deprecated “由客户端托管” is gone: a desktop client runs an *employee*, not a settings switch. The field stays in the
   *  schema only so an older config.json still loads; nothing reads it and nothing writes it. A stored `true` is turned
   *  into a DeepSeek Harness employee once at startup (`server/bot/client-hosted-migration.ts`) and then dropped. */
  clientHosted?: boolean;
  /** Explicit second level: ignore fixed own choices and route every aggregate-capable slot to MengBot. */
  forceTakeover?: boolean;
  /** Master switch for the unified registry overview. Absent means on (backward compatible). */
  selfModelsEnabled?: boolean;
  /** Canonical model ids switched off in the all-models registry. Absent means none. */
  disabledModels?: string[];
  /** Snapshot of the person's fixed choices, restored when force takeover is switched off. */
  capsBeforeForce?: AiStoredChoiceMap;
  migrationVersion?: number;
  migratedAt?: number;
  /** Monotonic write revision: a stale settings window's save is refused, never silently merged. */
  revision?: number;
  /** Set once by restore; a second restore is refused. */
  restoredAt?: number;
  /** The config copy written immediately before that restore. */
  restoreBackupFile?: string;
  /** The config.json copy written before migration, by filename. The server never exposes its path. */
  backupFile?: string;
  caps?: AiStoredChoiceMap;
  /** Models chosen for capabilities left on automatic while force takeover is on. Fixed caps are untouched. */
  assigned?: AiStoredAssignedMap;
  /** Capabilities excluded from takeover assignment; their existing choice is kept. */
  disabled?: AiStoredCapabilityId[];
  advanced?: AiAdvancedParams;
}

/** Canonical maps plus the deprecated legacy `voice` key (accepted in stored input, omitted from canonical output). */
export type AiStoredChoiceMap = Partial<Record<AiCapabilityId, AiCapabilityChoice>> & { voice?: AiCapabilityChoice };
export type AiStoredAssignedMap = Partial<Record<AiCapabilityId, string>> & { voice?: string };

export type AiLegacyVoiceClassification = AiSpeechCapabilityId | "both";
/** Optional richer classifier (server uses aggregate catalogue + own adapters); returns one speech slot, or both if ambiguous. */
export type AiLegacyVoiceClassifier = (modelId: string) => AiLegacyVoiceClassification | undefined;
export interface AiSettingsNormalizeOptions {
  classifyLegacyVoice?: AiLegacyVoiceClassifier;
}

const LEGACY_ASR_HINT = /asr|transcrib|whisper|sensevoice|paraformer|funasr|(^|[-_./])stt($|[-_./])|speech[-_./]?to[-_./]?text/i;

/** Pure fallback classifier for legacy voice pins: ASR family words -> asr, everything else keeps historical TTS default. */
export function legacyVoiceSlotForModel(modelId: string | null | undefined): AiSpeechCapabilityId {
  return LEGACY_ASR_HINT.test(aiModelName(modelId).toLowerCase()) ? "asr" : "tts";
}

const capabilityChoiceSchema = z.object({
  mode: z.enum(AI_MODES),
  modelId: z.string().trim().max(200).optional(),
  updatedAt: z.number().optional(),
}).strict();

export const aiSettingsSchema = z.object({
  takeover: z.boolean().optional(),
  clientHosted: z.boolean().optional(),
  forceTakeover: z.boolean().optional(),
  selfModelsEnabled: z.boolean().optional(),
  disabledModels: z.array(z.string().trim().min(1).max(300)).max(500).optional(),
  capsBeforeForce: z.object({
    chat: capabilityChoiceSchema.optional(),
    image: capabilityChoiceSchema.optional(),
    video: capabilityChoiceSchema.optional(),
    call: capabilityChoiceSchema.optional(),
    tts: capabilityChoiceSchema.optional(),
    asr: capabilityChoiceSchema.optional(),
    /** @deprecated historical single speech slot, read-compatible input only. */
    voice: capabilityChoiceSchema.optional(),
    judge: capabilityChoiceSchema.optional(),
  }).strict().optional(),
  migrationVersion: z.number().int().min(1).optional(),
  migratedAt: z.number().optional(),
  revision: z.number().int().min(0).optional(),
  restoredAt: z.number().optional(),
  restoreBackupFile: z.string().trim().max(200).optional(),
  backupFile: z.string().trim().max(200).optional(),
  caps: z.object({
    chat: capabilityChoiceSchema.optional(),
    image: capabilityChoiceSchema.optional(),
    video: capabilityChoiceSchema.optional(),
    call: capabilityChoiceSchema.optional(),
    tts: capabilityChoiceSchema.optional(),
    asr: capabilityChoiceSchema.optional(),
    /** @deprecated historical single speech slot, read-compatible input only. */
    voice: capabilityChoiceSchema.optional(),
    judge: capabilityChoiceSchema.optional(),
  }).strict().optional(),
  assigned: z.object({
    chat: z.string().trim().max(200).optional(),
    image: z.string().trim().max(200).optional(),
    video: z.string().trim().max(200).optional(),
    call: z.string().trim().max(200).optional(),
    tts: z.string().trim().max(200).optional(),
    asr: z.string().trim().max(200).optional(),
    /** @deprecated historical single speech slot, read-compatible input only. */
    voice: z.string().trim().max(200).optional(),
    judge: z.string().trim().max(200).optional(),
  }).strict().optional(),
  disabled: z.array(z.enum(AI_STORED_CAPABILITY_IDS)).max(AI_STORED_CAPABILITY_IDS.length).optional(),
  advanced: z.object({
    temperature: z.number().min(0).max(2).optional(),
    contextTokens: z.number().int().min(1_000).max(10_000_000).optional(),
    reasoning: z.enum(AI_REASONING_LEVELS).optional(),
    fallbackOrder: z.array(z.enum(["mengbot", "own", "error"])).max(3).optional(),
  }).strict().optional(),
}).strict();

export type AiSettingsInput = z.infer<typeof aiSettingsSchema>;

/** What the source prefix says, without trusting the rest of an id. */
export function aiModelSource(modelId: string | null | undefined): "mengbot" | "own" | null {
  if (modelId?.startsWith("mb:")) return "mengbot";
  if (modelId?.startsWith("own:")) return "own";
  return null;
}

/** The real provider model id inside a catalog id. */
export function aiModelName(modelId: string | null | undefined): string {
  return (modelId ?? "").replace(/^(mb|own):/, "");
}

/** Default takeover: on once a MengBot aggregate is actually configured, off otherwise. */
export function defaultTakeover(input: {
  accountConnected?: boolean;
  gatewayKeyConfigured?: boolean;
}): boolean {
  return input.accountConnected === true || input.gatewayKeyConfigured === true;
}

function validChoice(choice: AiCapabilityChoice | undefined): AiCapabilityChoice | undefined {
  if (!choice) return undefined;
  // A half-written fixed choice can never pin "nothing".
  if (choice.mode === "fixed" && !choice.modelId) return undefined;
  return { ...choice };
}

/**
 * Canonical choice map: explicit tts/asr always win; a historical `voice` only fills speech slots still unset.
 * - legacy auto -> both speech slots auto;
 * - legacy fixed -> classified into exactly one slot; the other stays automatic (never both);
 * - unknown/unclassified keeps the historical TTS meaning (the model id is preserved unchanged).
 * The legacy `voice` key itself is never emitted, making the result idempotent when normalized again.
 */
function canonicalChoiceMap(raw: AiStoredChoiceMap | undefined, options: AiSettingsNormalizeOptions): Partial<Record<AiCapabilityId, AiCapabilityChoice>> {
  const next: Partial<Record<AiCapabilityId, AiCapabilityChoice>> = {};
  if (!raw) return next;
  for (const id of AI_CAPABILITY_IDS) {
    const choice = validChoice(raw[id]);
    if (choice) next[id] = choice;
  }
  const legacy = validChoice(raw[AI_LEGACY_VOICE_ID]);
  if (!legacy) return next;
  if (legacy.mode === "auto") {
    for (const slot of AI_SPEECH_CAPABILITY_IDS) if (next[slot] === undefined) next[slot] = { ...legacy };
    return next;
  }
  const classified = (options.classifyLegacyVoice ?? legacyVoiceSlotForModel)(legacy.modelId!);
  // "both" is ambiguous for independent slots: keep the historical TTS interpretation and never pollute ASR.
  const target: AiSpeechCapabilityId = classified === "asr" ? "asr" : "tts";
  if (next[target] === undefined) next[target] = { ...legacy };
  const other: AiSpeechCapabilityId = target === "tts" ? "asr" : "tts";
  if (next[other] === undefined) next[other] = { mode: "auto" };
  return next;
}

function canonicalAssigned(raw: AiStoredAssignedMap | undefined, options: AiSettingsNormalizeOptions): Partial<Record<AiCapabilityId, string>> {
  const next: Partial<Record<AiCapabilityId, string>> = {};
  if (!raw) return next;
  for (const id of AI_CAPABILITY_IDS) if (raw[id] !== undefined) next[id] = raw[id];
  const legacy = raw[AI_LEGACY_VOICE_ID];
  if (legacy) {
    const classified = (options.classifyLegacyVoice ?? legacyVoiceSlotForModel)(legacy);
    const target: AiSpeechCapabilityId = classified === "asr" ? "asr" : "tts";
    if (next[target] === undefined) next[target] = legacy;
  }
  return next;
}

function canonicalDisabled(raw: readonly AiStoredCapabilityId[] | undefined): AiCapabilityId[] {
  const next: AiCapabilityId[] = [];
  const add = (slot: AiCapabilityId) => { if (!next.includes(slot)) next.push(slot); };
  for (const id of raw ?? []) {
    if (id === AI_LEGACY_VOICE_ID) { add("tts"); add("asr"); }
    else add(id);
  }
  return next;
}

/** A stable normal form: unknown keys are dropped by the schema; legacy voice is mapped into independent tts/asr slots. */
export function normalizeAiSettings(value: unknown, options: AiSettingsNormalizeOptions = {}): AiSettings | undefined {
  const parsed = aiSettingsSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const data = parsed.data;
  return {
    ...data,
    ...(data.capsBeforeForce !== undefined ? { capsBeforeForce: canonicalChoiceMap(data.capsBeforeForce as AiStoredChoiceMap, options) } : {}),
    ...(data.caps !== undefined ? { caps: canonicalChoiceMap(data.caps as AiStoredChoiceMap, options) } : {}),
    ...(data.assigned !== undefined ? { assigned: canonicalAssigned(data.assigned as AiStoredAssignedMap, options) } : {}),
    ...(data.disabled !== undefined ? { disabled: canonicalDisabled(data.disabled) } : {}),
  };
}

/**
 * The stored form and the settings screen must never contradict each other: force takeover only
 * exists inside takeover. Reading a legacy/broken value back drops the force flag and its
 * artefacts; a force flag left on an already-off takeover also restores the pre-force choices,
 * exactly like turning force off would have. Normal takeover (force off) is left untouched.
 */
export function canonicalAiSettings(value: unknown, options: AiSettingsNormalizeOptions = {}): AiSettings | undefined {
  const normalized = normalizeAiSettings(value, options);
  if (!normalized) return undefined;
  if (normalized.forceTakeover === true) {
    if (normalized.takeover === true) return normalized;
    return {
      ...normalized,
      takeover: false,
      forceTakeover: false,
      ...(normalized.capsBeforeForce !== undefined ? { caps: normalized.capsBeforeForce } : {}),
      capsBeforeForce: {},
      assigned: {},
    };
  }
  return {
    ...normalized,
    ...(normalized.forceTakeover === false ? { forceTakeover: false } : {}),
    capsBeforeForce: {},
    assigned: {},
  };
}

/** A compact, non-secret view for the settings screen. */
export interface AiSettingsView {
  takeover: boolean;
  /** @deprecated Reported for old clients only; the settings screen no longer offers or reads the hosting switch. */
  clientHosted: boolean;
  forceTakeover: boolean;
  /** Absent legacy settings and old fixtures mean enabled. */
  selfModelsEnabled?: boolean;
  disabledModels?: string[];
  caps: Partial<Record<AiCapabilityId, AiCapabilityChoice>>;
  capsBeforeForce: Partial<Record<AiCapabilityId, AiCapabilityChoice>>;
  assigned: Partial<Record<AiCapabilityId, string>>;
  disabled: AiCapabilityId[];
  advanced: AiAdvancedParams;
  migrationVersion: number;
  migratedAt?: number;
  revision: number;
  restoredAt?: number;
  restoreBackupFile?: string;
  backupFile?: string;
}

export interface AiSettingsViewDefaults {
  accountConnected?: boolean;
  gatewayKeyConfigured?: boolean;
  aggregateUsableCapabilities?: number;
  /** Server passes the catalogue/own-adapter classifier; pure callers use the keyword fallback. */
  classifyLegacyVoice?: AiLegacyVoiceClassifier;
}

export function aiSettingsView(
  value: AiSettings | undefined,
  defaults: AiSettingsViewDefaults = {},
): AiSettingsView {
  const normalized = canonicalAiSettings(value, defaults.classifyLegacyVoice ? { classifyLegacyVoice: defaults.classifyLegacyVoice } : {}) ?? {};
  return {
    takeover: normalized.takeover ?? false,
    clientHosted: normalized.clientHosted === true,
    forceTakeover: normalized.forceTakeover === true,
    selfModelsEnabled: normalized.selfModelsEnabled !== false,
    disabledModels: [...new Set(normalized.disabledModels ?? [])],
    caps: (normalized.caps ?? {}) as Partial<Record<AiCapabilityId, AiCapabilityChoice>>,
    capsBeforeForce: (normalized.capsBeforeForce ?? {}) as Partial<Record<AiCapabilityId, AiCapabilityChoice>>,
    assigned: (normalized.assigned ?? {}) as Partial<Record<AiCapabilityId, string>>,
    disabled: (normalized.disabled ?? []) as AiCapabilityId[],
    advanced: normalized.advanced ?? { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] },
    migrationVersion: normalized.migrationVersion ?? 0,
    revision: normalized.revision ?? 0,
    ...(normalized.migratedAt !== undefined ? { migratedAt: normalized.migratedAt } : {}),
    ...(normalized.restoredAt !== undefined ? { restoredAt: normalized.restoredAt } : {}),
    ...(normalized.restoreBackupFile ? { restoreBackupFile: normalized.restoreBackupFile } : {}),
    ...(normalized.backupFile ? { backupFile: normalized.backupFile } : {}),
  };
}
