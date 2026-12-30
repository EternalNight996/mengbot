import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMemoryEternalCapture,
  formatCaptureText,
  memoryEternalCaptureConfigPath,
  type StandaloneCapture,
} from "./memory-eternal-capture.ts";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-memory-eternal-capture-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A vault-shaped temp dir: config lives beside the vault, like ~/.mengbot/memory-eternal-config.json. */
function setup(config: Record<string, unknown>): { home: string; vault: string; configPath: string } {
  const home = tempDir();
  const vault = join(home, "memory-vault");
  const configPath = memoryEternalCaptureConfigPath(vault);
  writeFileSync(configPath, JSON.stringify(config), "utf8");
  return { home, vault, configPath };
}

const RUNTIME = join(process.cwd(), "third_party", "memory-eternal");

const LONG_REPLY = "我记下了：这个项目的发布流程是先在本地构建，再跑发布门禁，最后推送标签并在 GitHub 上创建 Release。".repeat(2);

describe("formatCaptureText", () => {
  it("labels the person and the bot so memory-eternal's own cleaner can title the exchange", () => {
    expect(formatCaptureText(" 阿游 ", " 梦神 ", " 好的 ")).toBe("用户：梦神\n助手（阿游）：好的");
  });

  it("falls back to a generic assistant label when the bot has no name", () => {
    expect(formatCaptureText("   ", "梦神", "收到")).toBe("用户：梦神\n助手（助手）：收到");
  });
});

describe("createMemoryEternalCapture gating", () => {
  it("does nothing when autoCapture or enabled is switched off in the config", async () => {
    for (const config of [{ enabled: false }, { autoCapture: false }]) {
      const { vault, configPath } = setup(config);
      const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created", path: "inbox/a.md" }));
      const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: () => {} });
      worker.queueCapture("thread-1", "阿游", formatCaptureText("阿游", "梦神", LONG_REPLY));
      await worker.flush();
      expect(capture).not.toHaveBeenCalled();
    }
  });

  it("passes vault, text, source and the ~/.mengbot-style DSH_HOME to the standalone pipeline", async () => {
    const { home, vault, configPath } = setup({ autoCapture: true, distillEnabled: false, captureMinChars: 20 });
    const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created", path: "inbox/a.md", degraded: true }));
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: () => {} });
    const text = formatCaptureText("阿游", "梦神", LONG_REPLY);
    worker.queueCapture("thread-1", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(1);
    const [vaultRoot, input, options] = capture.mock.calls[0]!;
    expect(vaultRoot).toBe(vault);
    expect(input).toBe(text);
    expect(options.source).toBe("mengbot");
    expect(options.env?.DSH_HOME).toBe(home);
    expect(options.minChars).toBe(20);
    expect(options.llm).toBe(false);
  });

  it("leaves distillation to the runtime when distillEnabled is not false", async () => {
    const { vault, configPath } = setup({});
    const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created", path: "inbox/a.md" }));
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: () => {} });
    worker.queueCapture("thread-1", "阿游", formatCaptureText("阿游", "梦神", LONG_REPLY));
    await worker.flush();
    expect(capture.mock.calls[0]![2].llm).toBeUndefined();
  });

  it("skips conversations shorter than captureMinChars and records why", async () => {
    const { home, vault, configPath } = setup({ captureMinChars: 200 });
    const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created" }));
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: () => {} });
    worker.queueCapture("thread-1", "阿游", "用户：好\n助手（阿游）：好");
    await worker.flush();
    expect(capture).not.toHaveBeenCalled();
    const logFile = join(home, "memory-eternal-capture.jsonl");
    expect(existsSync(logFile)).toBe(true);
    const entries = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries.at(-1)).toMatchObject({ sessionId: "thread-1", action: "skip" });
    expect(String(entries.at(-1)?.reason)).toContain("text too short");
  });

  it("honours captureCooldownMs per thread and still captures another thread", async () => {
    const { vault, configPath } = setup({ captureCooldownMs: 60_000 });
    let now = 1_000_000;
    const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created", path: "inbox/a.md" }));
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, now: () => now, log: () => {} });
    const text = formatCaptureText("阿游", "梦神", LONG_REPLY);
    worker.queueCapture("thread-1", "阿游", text);
    await worker.flush();
    now += 10_000;
    worker.queueCapture("thread-1", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(1);
    worker.queueCapture("thread-2", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(2);
    now += 60_000;
    worker.queueCapture("thread-1", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(3);
  });

  it("stops writing once maxCardsPerDay cards were written in the last 24 hours", async () => {
    const { vault, configPath } = setup({ maxCardsPerDay: 2, captureCooldownMs: 0 });
    let now = 5_000_000;
    const capture = vi.fn<StandaloneCapture>(async () => ({ ok: true, action: "created", path: "inbox/a.md" }));
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, now: () => now, log: () => {} });
    const text = formatCaptureText("阿游", "梦神", LONG_REPLY);
    for (const thread of ["t1", "t2", "t3"]) worker.queueCapture(thread, "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(2);
    now += 86_400_001;
    worker.queueCapture("t4", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(3);
  });

  it("counts only cards that were really created or appended toward the daily quota", async () => {
    const { vault, configPath } = setup({ maxCardsPerDay: 1, captureCooldownMs: 0 });
    const capture = vi.fn<StandaloneCapture>()
      .mockResolvedValueOnce({ ok: false, action: "skipped", reason: "text is runtime noise" })
      .mockResolvedValue({ ok: true, action: "created", path: "inbox/a.md" });
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: () => {}, now: () => 7_000_000 });
    const text = formatCaptureText("阿游", "梦神", LONG_REPLY);
    worker.queueCapture("t1", "阿游", text);
    await worker.flush();
    worker.queueCapture("t2", "阿游", text);
    await worker.flush();
    worker.queueCapture("t3", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("keeps the queue alive after a capture failure", async () => {
    const { vault, configPath } = setup({ captureCooldownMs: 0 });
    const capture = vi.fn<StandaloneCapture>()
      .mockRejectedValueOnce(new Error("disk gone"))
      .mockResolvedValue({ ok: true, action: "created", path: "inbox/a.md" });
    const logged: string[] = [];
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env: {}, capture, log: (line) => logged.push(line) });
    const text = formatCaptureText("阿游", "梦神", LONG_REPLY);
    worker.queueCapture("t1", "阿游", text);
    worker.queueCapture("t2", "阿游", text);
    await worker.flush();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(logged.join("\n")).toContain("disk gone");
  });
});

describe("createMemoryEternalCapture with the bundled runtime", () => {
  it("writes a real vault card and capture-log entry with the vendored pipeline, without any LLM", async () => {
    expect(existsSync(join(RUNTIME, "lib", "capture-run.js"))).toBe(true);
    const { home, vault, configPath } = setup({ enabled: true, autoCapture: true, distillEnabled: false, auditMode: "none", captureMinChars: 20, captureCooldownMs: 0, maxCardsPerDay: 1000 });
    // A clean env: no MEMORY_LLM_* / OPENAI_* leak from the developer's shell, and DSH_HOME must not point at the real ~/.dsh.
    const env: NodeJS.ProcessEnv = { DSH_HOME: join(home, "runtime-home") };
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env, log: () => {} });
    const person = "梦神";
    const reply = "这个项目的发布流程是先在本地构建，再跑发布门禁，最后推送标签并在 GitHub 上创建 Release。" + LONG_REPLY;
    const text = formatCaptureText("阿游", person, reply);
    expect(text.length).toBeGreaterThanOrEqual(120);

    worker.queueCapture("thread-real", "阿游", text);
    await worker.flush();

    // memory-eternal stores cards in SQLite (the vault DB); markdown is materialized from it.
    const db = new DatabaseSync(join(vault, "memory-eternal.db"), { readOnly: true });
    try {
      const rows = db.prepare("SELECT title, body, status, kind, source FROM cards WHERE source = 'mengbot'").all() as Array<{ title: string; body: string; status: string; kind: string; source: string }>;
      expect(rows.length, "a card should have been written into the temp vault").toBeGreaterThanOrEqual(1);
      expect(rows[0]!.body).toContain("发布流程是先在本地构建");
      expect(rows[0]!.body).toContain("梦神");
      expect(rows[0]!.status, "auditMode none approves the raw card").toBe("approved");
      expect(rows[0]!.kind).toBe("content");
    } finally {
      db.close();
    }

    const logFile = join(home, "memory-eternal-capture.jsonl");
    expect(existsSync(logFile)).toBe(true);
    const entries = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries.some((entry) => entry.sessionId === "thread-real" && entry.action === "created")).toBe(true);
    // The real ~/.dsh was never the logging home.
    expect(existsSync(join(home, "runtime-home", "memory-eternal-capture.jsonl"))).toBe(false);
    // Release the runtime's cached SQLite handle so the temp dir can be removed on Windows.
    const dbMod = await import(pathToFileURL(join(RUNTIME, "lib", "db.js")).href) as { closeAllDb?: () => void };
    dbMod.closeAllDb?.();
  }, 30_000);

  it("keeps the default auditMode=all cards pending until the person approves them", async () => {
    const { home, vault, configPath } = setup({ autoCapture: true, distillEnabled: false, captureMinChars: 20, captureCooldownMs: 0 });
    const env: NodeJS.ProcessEnv = { DSH_HOME: join(home, "runtime-home") };
    const worker = createMemoryEternalCapture({ vaultDir: vault, configPath, runtimeDir: RUNTIME, env, log: () => {} });
    worker.queueCapture("thread-pending", "阿游", formatCaptureText("阿游", "梦神", LONG_REPLY));
    await worker.flush();
    const db = new DatabaseSync(join(vault, "memory-eternal.db"), { readOnly: true });
    try {
      const rows = db.prepare("SELECT status, body, source FROM quarantine WHERE source = 'mengbot'").all() as Array<{ status: string; body: string; source: string }>;
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0]!.status).toBe("pending");
      expect(rows[0]!.body).toContain("发布流程是先在本地构建");
    } finally {
      db.close();
    }
    const dbMod = await import(pathToFileURL(join(RUNTIME, "lib", "db.js")).href) as { closeAllDb?: () => void };
    dbMod.closeAllDb?.();
  }, 30_000);
});
