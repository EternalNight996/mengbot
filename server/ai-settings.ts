// AI settings migration: the one-time move from the old provider/model screens to the unified
// `ai` section. A migration always copies config.json first, is idempotent, and keeps a one-shot
// restore path for the old sections. Credentials are never returned to a screen from here.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  AI_MIGRATION_VERSION,
  type AiCapabilityId,
  type AiCapabilityChoice,
  type AiSettings,
} from "../shared/ai-settings.ts";
import { writeFileAtomic } from "./atomic.ts";
import type { AppConfig } from "./config.ts";
import { isOurGateway } from "./gateway-account.ts";
import { aggregateUsableCapabilityCount } from "./ai-model-resolver.ts";

const CONFIG_FILE = "config.json";
/** Only files this module wrote are ever read back. */
const BACKUP_FILE = /^config\.json\.ai-migration-\d{8}-\d{6}\.bak$/;

export interface MigrationOutcome {
  ai: AiSettings;
  migrated: boolean;
  /** The copy written before the save, when there was a config file to copy. */
  backupFile: string | null;
}

function configPath(dataDir: string): string {
  return join(dataDir, CONFIG_FILE);
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** A settings window that still holds an older revision must reload, never overwrite. */
export function aiRevisionConflict(current: number | undefined, incoming: unknown): boolean {
  return typeof incoming === "number" && Number.isFinite(incoming) && incoming !== (current ?? 0);
}

/** Copy config.json before the first write. Returns the filename, or null when there is no file. */
export function backupBeforeMigration(dataDir: string, now = new Date()): string | null {
  const source = configPath(dataDir);
  if (!existsSync(source)) return null;
  const name = `config.json.ai-migration-${stamp(now)}.bak`;
  writeFileAtomic(join(dataDir, name), readFileSync(source, "utf8"), { mode: 0o600 });
  return name;
}

function fixed(modelId: string): AiCapabilityChoice {
  return { mode: "fixed", modelId, updatedAt: Date.now() };
}

/** The old manual picks, as fixed overrides. Nothing the old config did not actually choose is invented. */
export function legacyCapabilityChoices(cfg: AppConfig): AiSettings["caps"] {
  const caps: AiSettings["caps"] = {};
  const image = cfg.imageGen;
  if (image) {
    const custom = image.provider === "custom" && Boolean(image.customModel?.trim());
    if (custom) caps.image = fixed(`${isOurGateway(image.customUrl) ? "mb" : "own"}:${image.customModel!.trim()}`);
    else if (image.provider === "xai") caps.image = fixed("own:grok-imagine-image-2.0");
    else if (image.provider === "openai" || image.provider === undefined) caps.image = fixed("own:gpt-image-2");
  }
  if (cfg.videoGen?.model?.trim()) {
    const source = isOurGateway(cfg.videoGen.baseUrl) ? "mb" : "own";
    caps.video = fixed(`${source}:${cfg.videoGen.model.trim()}`);
  }
  const tts = cfg.tts;
  if (tts?.provider && tts.provider !== "system") {
    const providerModel: Record<string, string> = {
      elevenlabs: "elevenlabs", fish: "fish-audio", gemini: tts.model?.trim() || "gemini-tts",
      chatterbox: tts.model?.trim() || "chatterbox", xai: "xai-tts", moss: "moss-tts",
      deepseek: "deepseek-tts",
    };
    const model = providerModel[tts.provider];
    if (model) caps.voice = fixed(`own:${model}`);
  }
  const decider = cfg.decider;
  if (decider?.provider === "openrouter" && decider.openrouterModel?.trim()) {
    caps.judge = fixed(`own:${decider.openrouterModel.trim()}`);
  } else if (decider?.workersAiToken?.trim()) {
    caps.judge = fixed("own:workersai");
  } else if (decider?.provider === "jev" || decider?.key?.trim()) {
    caps.judge = fixed("own:jev");
  }
  if (cfg.live && (cfg.live.provider || cfg.live.key)) {
    const model = cfg.live.provider && cfg.live.provider !== "openai" && cfg.live.provider !== "azure"
      ? `own:${cfg.live.provider}`
      : "own:gpt-realtime";
    caps.call = fixed(model);
  }
  return caps;
}

/** A gateway key/URL pair that is actually ours counts as an aggregate. */
export function aggregateConfigured(cfg: AppConfig): boolean {
  if (cfg.mengbotAccount?.connected === true) return true;
  return Boolean(cfg.openaiCompat?.key?.trim()) && isOurGateway(cfg.openaiCompat?.url);
}

/** The value migration writes when no `ai` section exists yet. Idempotent: an existing current
 * section is returned unchanged, so opening the screen twice never moves a later choice. */
export function migrateAiValue(cfg: AppConfig, existing: AiSettings | undefined, backupFile: string | null): MigrationOutcome {
  if (existing?.migrationVersion === AI_MIGRATION_VERSION) {
    return { ai: existing, migrated: false, backupFile: existing.backupFile ?? null };
  }
  const caps = existing?.caps ?? legacyCapabilityChoices(cfg);
  const ai: AiSettings = {
    takeover: existing?.takeover ?? (aggregateConfigured(cfg) && aggregateUsableCapabilityCount() > 0),
    migrationVersion: AI_MIGRATION_VERSION,
    migratedAt: Date.now(),
    revision: existing?.revision ?? 0,
    ...(backupFile ? { backupFile } : existing?.backupFile ? { backupFile: existing.backupFile } : {}),
    ...(caps && Object.keys(caps).length ? { caps } : {}),
    ...(existing?.advanced ? { advanced: existing.advanced } : {}),
  };
  return { ai, migrated: true, backupFile: backupFile ?? existing?.backupFile ?? null };
}

function listBackups(dataDir: string): string[] {
  try {
    return readdirSync(dataDir).filter((name) => BACKUP_FILE.test(name)).sort().reverse();
  } catch {
    return [];
  }
}

/** The newest backup this module wrote, for the restore row. */
export function latestAiBackup(dataDir: string): string | null {
  return listBackups(dataDir)[0] ?? null;
}

function readBackup(dataDir: string, name: string): Record<string, unknown> | null {
  if (!BACKUP_FILE.test(name)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dataDir, name), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** The sections the old screens owned. Restoring only these leaves unrelated settings alone. */
export const LEGACY_AI_SECTIONS = ["imageGen", "videoGen", "tts", "decider", "live", "newBots"] as const;

/** Copy the current config before a restore, so even an undo can be undone once. */
export function backupBeforeRestore(dataDir: string, now = new Date()): string | null {
  const source = configPath(dataDir);
  if (!existsSync(source)) return null;
  const name = `config.json.ai-restore-${stamp(now)}.bak`;
  writeFileAtomic(join(dataDir, name), readFileSync(source, "utf8"), { mode: 0o600 });
  return name;
}

export interface RestoreOutcome {
  ok: boolean;
  backupFile?: string;
  restoreBackupFile?: string;
  restored?: string[];
  error?: string;
  alreadyRestored?: boolean;
}

/** Put the old sections back exactly as the backup held them. A second restore is refused: the
 * old sections were already restored once, and doing it again would overwrite later edits. */
export function restoreOldAiConfig(dataDir: string, cfg: AppConfig, name?: string): RestoreOutcome & { ai?: AiSettings } {
  if (cfg.ai?.restoredAt) {
    return { ok: false, alreadyRestored: true, error: "This workspace has already been restored once; edit the current settings instead." };
  }
  const backupFile = name ?? latestAiBackup(dataDir);
  if (!backupFile) return { ok: false, error: "No migration backup was found." };
  const backup = readBackup(dataDir, backupFile);
  if (!backup) return { ok: false, error: "That migration backup could not be read." };
  const restoreBackupFile = backupBeforeRestore(dataDir);
  if (!restoreBackupFile) return { ok: false, error: "config.json could not be copied; nothing was restored." };
  const config = configPath(dataDir);
  let disk: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(config, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) disk = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, error: "config.json could not be read; nothing was restored." };
  }
  for (const section of LEGACY_AI_SECTIONS) {
    if (Object.hasOwn(backup, section)) disk[section] = backup[section];
    else delete disk[section];
  }
  const caps = legacyCapabilityChoices({ ...cfg, ...(disk as Partial<AppConfig>) });
  const ai: AiSettings = {
    takeover: aggregateConfigured({ ...cfg, ...(disk as Partial<AppConfig>) }),
    migrationVersion: AI_MIGRATION_VERSION,
    migratedAt: Date.now(),
    revision: (cfg.ai?.revision ?? 0) + 1,
    restoredAt: Date.now(),
    restoreBackupFile,
    backupFile,
    ...(caps && Object.keys(caps).length ? { caps } : {}),
  };
  disk.ai = ai;
  writeFileAtomic(config, JSON.stringify(disk, null, 2), { mode: 0o600 });
  return { ok: true, backupFile, restoreBackupFile, restored: [...LEGACY_AI_SECTIONS], ai };
}

/** Only the capability ids the old config names, for a screen that wants a per-capability note. */
export function migratedCapabilityIds(caps: AiSettings["caps"]): AiCapabilityId[] {
  return (Object.keys(caps ?? {}) as AiCapabilityId[]).filter((id) => caps?.[id]?.mode === "fixed");
}
