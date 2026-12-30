import { describe, expect, it } from "vitest";
import {
  checkMcpCommandRuntime,
  launcherName,
  MCP_PACKAGE_START_TIMEOUT_MS,
  MCP_STDIO_PROBE_TIMEOUT_MS,
  stdioProbeTimeoutMs,
} from "./mcp/mcp-runtime.ts";

describe("MCP runtime preflight and timeout hints", () => {
  it("gives package runners 120 seconds for their first handshake and other programs 8 seconds", () => {
    expect(MCP_PACKAGE_START_TIMEOUT_MS).toBe(120_000);
    expect(MCP_STDIO_PROBE_TIMEOUT_MS).toBe(8_000);
    for (const command of ["npx", "npx.cmd", "npx -y @modelcontextprotocol/server-fetch", "uvx", "/usr/local/bin/uvx", "uv", "bunx", "pnpm dlx", "pipx"]) {
      expect(stdioProbeTimeoutMs(command), command).toBe(120_000);
    }
    for (const command of ["node", process.execPath, "python", "python3", "docker", "/opt/homebrew/bin/my-server"]) {
      expect(stdioProbeTimeoutMs(command), command).toBe(8_000);
    }
    expect(launcherName("C:\\tools\\npx.cmd -y pkg")).toBe("npx");
  });

  it("reports missing uv/uvx with an actionable install hint instead of pretending to connect", () => {
    for (const command of ["uv", "uvx", "/usr/local/bin/uvx"]) {
      const check = checkMcpCommandRuntime(command, { which: () => null });
      expect(check.ok).toBe(false);
      if (check.ok) continue;
      expect(check.code).toBe("runtime-missing");
      expect(check.runtime).toBe(command.endsWith("uv") && !command.endsWith("uvx") ? "uv" : "uvx");
      expect(check.error).toContain("uv");
      expect(check.error).toContain("npx-based");
    }
  });

  it("treats the Microsoft Store python.exe placeholder as unusable Python", () => {
    const check = checkMcpCommandRuntime("python", {
      which: () => "C:\\Users\\someone\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe",
    });
    expect(check).toMatchObject({ ok: false, code: "runtime-placeholder", runtime: "python" });
    if (!check.ok) expect(check.error).toContain("Microsoft Store placeholder");
  });

  it("accepts a real python.exe and node/npx found on PATH", () => {
    expect(checkMcpCommandRuntime("python", { which: () => "/usr/bin/python3" })).toEqual({ ok: true, runtime: "python" });
    expect(checkMcpCommandRuntime("node", { which: () => "C:\\nvm4w\\nodejs\\node.exe" })).toEqual({ ok: true, runtime: "node" });
    expect(checkMcpCommandRuntime("npx -y some-mcp", { which: () => "C:\\nvm4w\\nodejs\\npx.cmd" })).toEqual({ ok: true, runtime: "npx" });
    expect(checkMcpCommandRuntime(process.execPath)).toMatchObject({ ok: true });
  });

  it("names a missing unknown command without leaking a full path", () => {
    const check = checkMcpCommandRuntime("/secret/place/mengbot-mcp", { which: () => null });
    expect(check).toMatchObject({ ok: false, code: "runtime-missing", runtime: "mengbot-mcp" });
    if (!check.ok) expect(check.error).not.toContain("/secret/place");
  });
});
