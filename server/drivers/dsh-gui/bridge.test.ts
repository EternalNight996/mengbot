import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bridgeAnswer, defaultBridgeFile, readBridgeDiscovery } from "./bridge.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function discovery(value: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "mengbot-bridge-test-")); dirs.push(dir);
  const file = join(dir, "bridge.json"); writeFileSync(file, JSON.stringify(value)); return file;
}

describe("DSH Host plugin bridge", () => {
  it("reads only loopback HTTP discoveries with a real token", async () => {
    await expect(readBridgeDiscovery(discovery({ url: "http://127.0.0.1:2401", token: "a".repeat(64), v: 1, pid: 7 }))).resolves.toEqual({ url: "http://127.0.0.1:2401", token: "a".repeat(64), v: 1, pid: 7 });
    for (const bad of [{ url: "https://127.0.0.1:2401", token: "a".repeat(64) }, { url: "http://10.0.0.2:2401", token: "a".repeat(64) }, { url: "http://127.0.0.1:2401", token: "short" }]) await expect(readBridgeDiscovery(discovery(bad))).resolves.toBeNull();
    await expect(readBridgeDiscovery(join(tmpdir(), "mengbot-no-such-bridge.json"))).resolves.toBeNull();
    await expect(readBridgeDiscovery(discovery({ url: "http://[::1]:9", token: "b".repeat(32) }))).resolves.toMatchObject({ url: "http://[::1]:9" });
  });
  it("uses the private default discovery path or an explicit environment override", () => {
    expect(defaultBridgeFile({})).toMatch(/mengbot-bridge[\\/]bridge\.json$/);
    expect(defaultBridgeFile({ MENGBOT_DSH_BRIDGE_FILE: " D:\\bridge.json " })).toBe("D:\\bridge.json");
  });
  it("extracts the newest non-empty text answer, ignoring reasoning and tool-only records", () => {
    const value = { output: { records: [
      { type: "event", event: { type: "assistant/message", data: { message: { content: [{ type: "reasoning", text: "hidden" }, { type: "text", text: "最终回答" }] }, usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } } } },
      { type: "event", event: { type: "assistant/message", data: { message: { content: [{ type: "text", text: "更早" }] }, usage: { totalTokens: 5 } } } },
      { type: "event", event: { type: "tool/call" } },
    ] } };
    expect(bridgeAnswer(value)).toEqual({ text: "最终回答", usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } });
    expect(bridgeAnswer({ output: { records: [{ type: "event", event: { type: "assistant/message", data: { message: { content: [{ type: "reasoning", text: "only thinking" }] } } } }] } })).toBeNull();
    expect(bridgeAnswer({})).toBeNull();
  });
});
