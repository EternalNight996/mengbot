import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { AppConfig } from "./config.ts";
import {
  aiRevisionConflict, backupBeforeMigration, legacyCapabilityChoices, migrateAiValue, restoreOldAiConfig,
} from "./ai-settings.ts";
import { AI_MIGRATION_VERSION, aiSettingsView, canonicalAiSettings } from "../shared/ai-settings.ts";

const legacy = {
  imageGen: { provider: "custom", customUrl: "https://ark.cn-beijing.volces.com/api/v3", customModel: "doubao-seedream-5.0-flash", customApiKey: "secret" },
  videoGen: { enabled: true, baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "seedance-1-0-pro", apiKey: "secret" },
  tts: { provider: "elevenlabs", key: "secret", voice: "alloy" },
  decider: { enabled: true, provider: "openrouter", openrouterKey: "secret", openrouterModel: "deepseek/deepseek-v4-flash" },
  live: { provider: "openai", key: "secret", voice: "sol" },
  mengbotAccount: { connected: true, email: "person@example.test" },
  language: "zh",
} as unknown as AppConfig;

let dataDir = "";
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "mengbot-ai-migration-"));
  writeFileSync(join(dataDir, "config.json"), JSON.stringify(legacy, null, 2));
});

describe("AI settings migration", () => {
  it("turns the old manual picks into fixed overrides and never invents a pick", () => {
    const caps = legacyCapabilityChoices(legacy);
    expect(caps!.image?.modelId).toBe("own:doubao-seedream-5.0-flash");
    expect(caps!.video?.modelId).toBe("own:seedance-1-0-pro");
    expect(caps!.tts?.modelId).toBe("own:elevenlabs");
    expect(caps!.voice).toBeUndefined();
    expect(caps!.judge?.modelId).toBe("own:deepseek/deepseek-v4-flash");
    expect(caps!.call?.modelId).toBe("own:gpt-realtime");
    expect(legacyCapabilityChoices({} as AppConfig)).toEqual({});
  });

  it("writes a byte-for-byte backup before the first save, and is idempotent afterwards", () => {
    const backup = backupBeforeMigration(dataDir, new Date(2026, 10, 24, 9, 5, 7));
    expect(backup).toBe("config.json.ai-migration-20261124-090507.bak");
    expect(readFileSync(join(dataDir, backup!), "utf8")).toBe(readFileSync(join(dataDir, "config.json"), "utf8"));

    const first = migrateAiValue(legacy, undefined, backup);
    expect(first.migrated).toBe(true);
    expect(first.ai.migrationVersion).toBe(AI_MIGRATION_VERSION);
    expect(first.ai.takeover).toBe(true);
    expect(first.ai.backupFile).toBe(backup);
    expect(first.ai.revision).toBe(0);

    const second = migrateAiValue({ ...legacy, ai: first.ai }, first.ai, null);
    expect(second.migrated).toBe(false);
    expect(second.ai).toEqual(first.ai);
  });

  it("restores only the old AI sections and keeps unrelated settings", () => {
    const backup = backupBeforeMigration(dataDir, new Date(2026, 10, 24, 9, 5, 7))!;
    const current = {
      ...legacy,
      language: "en",
      imageGen: { provider: "openai" },
      videoGen: { enabled: false },
      ai: { takeover: true, migrationVersion: AI_MIGRATION_VERSION, revision: 2, backupFile: backup },
    };
    writeFileSync(join(dataDir, "config.json"), JSON.stringify(current, null, 2));
    const restored = restoreOldAiConfig(dataDir, current as unknown as AppConfig, backup);
    expect(restored.ok).toBe(true);
    const disk = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
    expect(disk.language).toBe("en");
    expect(disk.imageGen).toEqual(legacy.imageGen);
    expect(disk.videoGen).toEqual(legacy.videoGen);
    expect(disk.tts).toEqual(legacy.tts);
    expect(disk.ai.migrationVersion).toBe(AI_MIGRATION_VERSION);
    expect(disk.ai.backupFile).toBe(backup);
    expect(disk.ai.revision).toBe(3);
    expect(disk.ai.restoredAt).toBeTypeOf("number");
    expect(disk.ai.restoreBackupFile).toMatch(/^config\.json\.ai-restore-\d{8}-\d{6}\.bak$/);
    expect(readdirSync(dataDir).filter((name) => name.endsWith(".bak"))).toHaveLength(2);
    expect(readdirSync(dataDir)).toContain(disk.ai.restoreBackupFile);

    const again = restoreOldAiConfig(dataDir, disk as unknown as AppConfig, backup);
    expect(again).toMatchObject({ ok: false, alreadyRestored: true });
  });

  it("refuses a path that is not one of its own backups", () => {
    const result = restoreOldAiConfig(dataDir, legacy, "../config.json");
    expect(result.ok).toBe(false);
  });

  it("treats an older revision as a conflict and a missing one as legacy-compatible", () => {
    expect(aiRevisionConflict(4, 4)).toBe(false);
    expect(aiRevisionConflict(4, 3)).toBe(true);
    expect(aiRevisionConflict(4, undefined)).toBe(false);
    expect(aiRevisionConflict(undefined, 1)).toBe(true);
  });
});

describe("AI settings readback never contradicts itself", () => {
  const snapshot = { image: { mode: "fixed" as const, modelId: "own:gpt-image-2" } };

  it("drops force takeover when takeover is off and restores the pre-force choices", () => {
    const stored = {
      takeover: false, forceTakeover: true, revision: 4,
      caps: { image: { mode: "auto" as const }, chat: { mode: "auto" as const } },
      capsBeforeForce: snapshot,
      assigned: { image: "mb:image-fast" as const },
    };
    const view = aiSettingsView(stored);
    expect(view.takeover).toBe(false);
    expect(view.forceTakeover).toBe(false);
    expect(view.caps).toEqual(snapshot);
    expect(view.capsBeforeForce).toEqual({});
    expect(view.assigned).toEqual({});
    expect(view.revision).toBe(4);
  });

  it("clears force artifacts left behind when both flags are already off, and when takeover is on with force off", () => {
    const off = aiSettingsView({ takeover: false, forceTakeover: false, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } }, capsBeforeForce: snapshot, assigned: { image: "mb:x" } });
    expect(off).toMatchObject({ takeover: false, forceTakeover: false, capsBeforeForce: {}, assigned: {} });
    expect(off.caps.image).toEqual({ mode: "fixed", modelId: "own:gpt-image-2" });
    const plain = aiSettingsView({ takeover: true, forceTakeover: false, caps: {}, capsBeforeForce: snapshot, assigned: { image: "mb:x" } });
    expect(plain).toMatchObject({ takeover: true, forceTakeover: false, capsBeforeForce: {}, assigned: {} });
    // An ordinary takeover with no force data stays ordinary; readback does not invent force flags.
    const ordinary = aiSettingsView({ takeover: true, revision: 2 });
    expect(ordinary).toMatchObject({ takeover: true, forceTakeover: false, capsBeforeForce: {}, assigned: {} });
  });

  it("keeps a valid forced takeover untouched", () => {
    const stored = {
      takeover: true, forceTakeover: true, revision: 5,
      caps: { chat: { mode: "fixed" as const, modelId: "own:local-chat" } },
      capsBeforeForce: { chat: { mode: "auto" as const } },
      assigned: { image: "mb:image-fast" },
    };
    const view = aiSettingsView(stored);
    expect(view).toMatchObject({ takeover: true, forceTakeover: true, caps: stored.caps, capsBeforeForce: stored.capsBeforeForce, assigned: stored.assigned });
    expect(canonicalAiSettings(stored)).toMatchObject({ takeover: true, forceTakeover: true });
  });

  it("repairs the exact beta20 residue: force true on an off takeover with no snapshot restores to empty caps", () => {
    const view = aiSettingsView({ takeover: false, forceTakeover: true, capsBeforeForce: {}, assigned: {}, caps: { chat: { mode: "auto" } } });
    expect(view.takeover).toBe(false);
    expect(view.forceTakeover).toBe(false);
    expect(view.capsBeforeForce).toEqual({});
    expect(view.assigned).toEqual({});
  });
});
