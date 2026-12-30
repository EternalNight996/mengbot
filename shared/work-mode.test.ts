import { describe, expect, it } from "vitest";
import {
  CHAT_MODE_CAPABILITIES,
  DEFAULT_WORK_MODE,
  MINIMAL_MODE_CAPABILITIES,
  STANDARD_MODE_CAPABILITIES,
  WORK_MODES,
  isWorkMode,
  parseWorkMode,
  TOOL_CAPABILITIES,
} from "./work-mode.ts";

describe("work modes", () => {
  it("offers exactly standard, chat and minimal", () => {
    expect([...WORK_MODES]).toEqual(["standard", "chat", "minimal"]);
    expect(DEFAULT_WORK_MODE).toBe("standard");
  });

  it("recognises only the three modes", () => {
    for (const mode of WORK_MODES) expect(isWorkMode(mode)).toBe(true);
    for (const value of [undefined, null, "", "Standard", "ptc", "cordis", "creator", 1, {}]) expect(isWorkMode(value)).toBe(false);
  });

  it("reads absent or unknown stored values as standard", () => {
    expect(parseWorkMode(undefined)).toBe("standard");
    expect(parseWorkMode("chat")).toBe("chat");
    expect(parseWorkMode("minimal")).toBe("minimal");
    expect(parseWorkMode("ptc")).toBe("standard");
  });

  it("keeps the capability sets consistent", () => {
    const all = new Set<string>(TOOL_CAPABILITIES);
    for (const capability of [...STANDARD_MODE_CAPABILITIES, ...CHAT_MODE_CAPABILITIES, ...MINIMAL_MODE_CAPABILITIES]) {
      expect(all.has(capability)).toBe(true);
    }
    // Chat never grants files, the shell or computer control.
    expect(CHAT_MODE_CAPABILITIES).toEqual(["web.search", "web.fetch"]);
    // Minimal keeps the shell and image reading only.
    expect(MINIMAL_MODE_CAPABILITIES).toEqual(["shell.exec", "image.read"]);
    // Standard requires the six core tools.
    expect(STANDARD_MODE_CAPABILITIES).toEqual(["fs.read", "fs.edit", "fs.write", "shell.exec", "web.search", "web.fetch"]);
  });
});
