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

export const AI_CAPABILITY_IDS = ["chat", "image", "video", "call", "voice", "judge"] as const;
export type AiCapabilityId = (typeof AI_CAPABILITY_IDS)[number];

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
  /** Snapshot of the person's fixed choices, restored when force takeover is switched off. */
  capsBeforeForce?: Partial<Record<AiCapabilityId, AiCapabilityChoice>>;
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
  caps?: Partial<Record<AiCapabilityId, AiCapabilityChoice>>;
  /** Models chosen for capabilities left on automatic while force takeover is on. Fixed caps are untouched. */
  assigned?: Partial<Record<AiCapabilityId, string>>;
  /** Capabilities excluded from takeover assignment; their existing choice is kept. */
  disabled?: AiCapabilityId[];
  advanced?: AiAdvancedParams;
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
  capsBeforeForce: z.object({
    chat: capabilityChoiceSchema.optional(),
    image: capabilityChoiceSchema.optional(),
    video: capabilityChoiceSchema.optional(),
    call: capabilityChoiceSchema.optional(),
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
    voice: capabilityChoiceSchema.optional(),
    judge: capabilityChoiceSchema.optional(),
  }).strict().optional(),
  assigned: z.object({
    chat: z.string().trim().max(200).optional(),
    image: z.string().trim().max(200).optional(),
    video: z.string().trim().max(200).optional(),
    call: z.string().trim().max(200).optional(),
    voice: z.string().trim().max(200).optional(),
    judge: z.string().trim().max(200).optional(),
  }).strict().optional(),
  disabled: z.array(z.enum(AI_CAPABILITY_IDS)).max(AI_CAPABILITY_IDS.length).optional(),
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

/** A stable normal form: unknown keys are dropped by the schema, and a fixed choice without an id
 * is treated as automatic so a half-written patch can never pin "nothing". */
export function normalizeAiSettings(value: unknown): AiSettings | undefined {
  const parsed = aiSettingsSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const caps = parsed.data.caps;
  if (!caps) return parsed.data;
  const next: AiSettings["caps"] = {};
  for (const id of AI_CAPABILITY_IDS) {
    const choice = caps[id];
    if (!choice) continue;
    if (choice.mode === "fixed" && !choice.modelId) continue;
    next[id] = choice;
  }
  return { ...parsed.data, caps: next };
}

/**
 * The stored form and the settings screen must never contradict each other: force takeover only
 * exists inside takeover. Reading a legacy/broken value back drops the force flag and its
 * artefacts; a force flag left on an already-off takeover also restores the pre-force choices,
 * exactly like turning force off would have. Normal takeover (force off) is left untouched.
 */
export function canonicalAiSettings(value: unknown): AiSettings | undefined {
  const normalized = normalizeAiSettings(value);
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

export function aiSettingsView(
  value: AiSettings | undefined,
  _defaults: { accountConnected?: boolean; gatewayKeyConfigured?: boolean; aggregateUsableCapabilities?: number } = {},
): AiSettingsView {
  const normalized = canonicalAiSettings(value) ?? {};
  return {
    takeover: normalized.takeover ?? false,
    clientHosted: normalized.clientHosted === true,
    forceTakeover: normalized.forceTakeover === true,
    caps: normalized.caps ?? {},
    capsBeforeForce: normalized.capsBeforeForce ?? {},
    assigned: normalized.assigned ?? {},
    disabled: normalized.disabled ?? [],
    advanced: normalized.advanced ?? { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] },
    migrationVersion: normalized.migrationVersion ?? 0,
    revision: normalized.revision ?? 0,
    ...(normalized.migratedAt !== undefined ? { migratedAt: normalized.migratedAt } : {}),
    ...(normalized.restoredAt !== undefined ? { restoredAt: normalized.restoredAt } : {}),
    ...(normalized.restoreBackupFile ? { restoreBackupFile: normalized.restoreBackupFile } : {}),
    ...(normalized.backupFile ? { backupFile: normalized.backupFile } : {}),
  };
}
