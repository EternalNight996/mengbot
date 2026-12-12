// What a turn costs when the agent names no token counts: its context readings are the only evidence, and they must never
// be passed off as measured tokens. DeepSeek and Kimi send `usage_update {used,size}` and a bare `{stopReason}` result.
import { chmodSync, mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ensureDirs } from "../../config.ts";
import type { ProviderDriver, ProviderInstance } from "../../contracts.ts";
import { recordEvents, type EventRecorder } from "../../testing/events.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { estimateContextSpend } from "../../usage/usage-ledger.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";
import { readSessionReport } from "./session-reports.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");

const SUPPORT: AcpSupport = {
  driverKind: "tokenUsageTest",
  displayName: "Token Usage Test",
  models: { default: "m-one", options: [{ id: "m-one", label: "One" }] },
  defaultCli: FAKE_CLI,
  nativeSource: "test.acp",
  loginNote: "never reached",
  spawnArgs: () => [],
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: () => true,
};
const TokenUsageDriver = createAcpDriver(SUPPORT);

const usageState = (): { usagePeak: number | null; usageLast: number | null; usageCompacted: boolean } =>
  ({ usagePeak: null, usageLast: null, usageCompacted: false });

describe("estimateContextSpend", () => {
  it("books every call's prompt as the context the previous call left, and never as tokens the agent reported", () => {
    // Two calls: the first sent its prompt, the second re-sent what the first left behind (48000).
    // 第二次起的重发算缓存命中（厂商上下文缓存的那部分），单独记进 cachedInput。
  expect(estimateContextSpend({ samples: [48_000, 61_000] })).toEqual({ input: 96_000, output: 0, cachedInput: 48_000 });
  });

  it("starts from the context the turn began with when a previous reading names it", () => {
    expect(estimateContextSpend({ baseline: 40_000, samples: [48_000, 61_000] })).toEqual({ input: 88_000, output: 0, cachedInput: 48_000 });
  });

  it("counts the reply text as output, four UTF-8 bytes to a token", () => {
    expect(estimateContextSpend({ samples: [10_000], outputBytes: 40 })).toEqual({ input: 10_000, output: 10, cachedInput: 0 });
    expect(estimateContextSpend({ samples: [10_000], outputBytes: 3 })).toEqual({ input: 10_000, output: 1, cachedInput: 0 });
  });

  it("says nothing when the agent reported no context at all, and drops readings that are not positive counts", () => {
    expect(estimateContextSpend({ samples: [] })).toBeNull();
    expect(estimateContextSpend({ samples: [0, -1, Number.NaN] })).toBeNull();
    expect(estimateContextSpend({ samples: [0, 9_000] })).toEqual({ input: 9_000, output: 0, cachedInput: 0 });
  });
});

describe("a usage_update is a context reading, not a token count", () => {
  it("yields the context and window alone, so nothing can read it as input or output tokens", () => {
    const report = readSessionReport(
      { sessionUpdate: "usage_update", used: 48_000, size: 200_000 },
      undefined,
      usageState(),
      { sessionId: "s-1" },
    );
    expect(report).toEqual({ context: { contextTokens: 48_000, contextWindow: 200_000 } });
    expect(report).not.toHaveProperty("input");
    expect(report).not.toHaveProperty("output");
  });

  it("records the reading on the turn's usage state for the split-prompt receipt", () => {
    const state = usageState();
    readSessionReport({ sessionUpdate: "usage_update", used: 61_000 }, undefined, state, { sessionId: "s-1" });
    expect(state).toMatchObject({ usageLast: 61_000, usagePeak: 61_000 });
  });
});

describe("a turn's token row", () => {
  let scratch = "";
  let instance: ProviderInstance | null = null;
  let recorder: EventRecorder | null = null;
  let usageFile = "";
  let failureFile = "";

  const create = async (): Promise<ProviderDriver> => {
    instance = await TokenUsageDriver.create({
      instanceId: "token-usage",
      displayName: "Token usage",
      environment: {},
      enabled: true,
      config: { cli: FAKE_CLI, fullAuto: false },
    });
    recorder = recordEvents(instance.adapter);
    return TokenUsageDriver;
  };

  beforeEach(() => {
    ensureDirs();
    chmodSync(FAKE_CLI, 0o755);
    scratch = mkdtempSync(join(tmpdir(), "mengbot-acp-token-usage-"));
    usageFile = join(scratch, "usage.json");
    failureFile = join(scratch, "failure.json");
    writeFileSync(usageFile, "[]");
    process.env.FAKE_ACP_USAGE_UPDATES_FILE = usageFile;
    process.env.FAKE_ACP_RPC_FAILURE_FILE = failureFile;
  });

  afterEach(async () => {
    delete process.env.FAKE_ACP_USAGE_UPDATES_FILE;
    delete process.env.FAKE_ACP_RPC_FAILURE_FILE;
    delete process.env.FAKE_ACP_RPC_FAILURE_AFTER_USAGE;
    recorder?.stop();
    await instance?.dispose();
    await removeTempDir(scratch);
  });

  /** Each usage event's figures alone: the recorder adds ids and times that no assertion here is about. */
  const usageFigures = (): Array<{ input: number; output: number; contextTokens?: number }> =>
    (recorder?.events ?? []).flatMap((event) => {
      if (event.type !== "thread.token-usage.updated") return [];
      const usage = event as { input: number; output: number; contextTokens?: number };
      return [{ input: usage.input, output: usage.output, ...(usage.contextTokens === undefined ? {} : { contextTokens: usage.contextTokens }) }];
    });

  it("is booked from the context readings when the result names no tokens", async () => {
    writeFileSync(usageFile, JSON.stringify([48_000, 61_000]));
    process.env.FAKE_ACP_RPC_FAILURE_AFTER_USAGE = "1";
    writeFileSync(failureFile, JSON.stringify({ code: -32603, message: "fake acp: failed after its usage reports" }));
    await create();
    const { turnId } = await instance!.adapter.sendTurn({ threadId: "t-token-usage-estimate", text: "go" });
    expect(await recorder!.until((event) => event.type === "turn.completed" && (event as { turnId?: string }).turnId === turnId))
      .toMatchObject({ ok: false });

    // The context readings stay context: they are never rewritten into the token counts the agent never sent.
    expect(usageFigures().filter((event) => event.contextTokens !== undefined).map((event) => event.input))
      .toEqual([0, 0]);
    // The turn is booked once, from the readings, instead of a row of zeros.
    expect(usageFigures().filter((event) => event.input > 0)).toEqual([{ input: 96_000, output: 0 }]);
    unlinkSync(failureFile);
  });

  it("keeps the agent's own counts when the result has them, and adds no estimate", async () => {
    writeFileSync(usageFile, JSON.stringify([48_000]));
    await create();
    const { turnId } = await instance!.adapter.sendTurn({ threadId: "t-token-usage-reported", text: "go" });
    await recorder!.until((event) => event.type === "turn.completed" && (event as { turnId?: string }).turnId === turnId);

    expect(usageFigures().filter((event) => event.input > 0)).toEqual([{ input: 10, output: 5 }]);
  });
});
