import { beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  api: vi.fn(),
  load: vi.fn(),
}));

vi.mock("@/state/store", () => ({
  api: (...args: unknown[]) => fx.api(...args),
  ApiError: class ApiError extends Error { status = 0; rawMessage = ""; },
}));
vi.mock("@/lib/mcp-servers", () => ({
  loadMcpServers: (...args: unknown[]) => fx.load(...args),
}));

import {
  connectJianying, JIANYING_CONNECTOR_PACKAGE, JIANYING_CONNECTOR_VERSION, JIANYING_SERVER_NAME,
  jianyingStateFromServers, probeJianying,
} from "./jianying-mcp";

beforeEach(() => {
  fx.api.mockReset();
  fx.load.mockReset();
});

describe("jianying connector state", () => {
  it("reads the connector state from the host's one server list", () => {
    expect(jianyingStateFromServers(null)).toBe("unknown");
    expect(jianyingStateFromServers([])).toBe("missing");
    expect(jianyingStateFromServers([{ name: "fetch", enabled: true }])).toBe("missing");
    expect(jianyingStateFromServers([{ name: "jianying", enabled: false }])).toBe("disabled");
    expect(jianyingStateFromServers([{ name: "jianying", enabled: true }])).toBe("enabled");
  });
});

describe("connecting the official Jianying connector", () => {
  it("saves it disabled, probes it for real, then enables it and refreshes the list", async () => {
    fx.load.mockResolvedValueOnce([]).mockResolvedValueOnce([{ name: JIANYING_SERVER_NAME, enabled: true }]);
    fx.api.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === "/api/mcp/runtime-check") return { ok: true };
      if (path === "/api/mcp/servers" && options?.method === "POST") return { ok: true };
      if (path === "/api/mcp/servers/jianying/test") return { ok: true };
      if (path === "/api/mcp/servers/jianying" && options?.method === "PATCH") return { ok: true };
      throw new Error("unexpected " + path);
    });

    await expect(connectJianying()).resolves.toEqual({ ok: true });

    const paths = fx.api.mock.calls.map((call) => call[0] as string);
    expect(paths).toEqual(["/api/mcp/runtime-check", "/api/mcp/servers", "/api/mcp/servers/jianying/test", "/api/mcp/servers/jianying"]);
    const saved = JSON.parse(String((fx.api.mock.calls[1]![1] as { body?: string }).body));
    expect(saved).toEqual({
      name: "jianying",
      command: "npx",
      args: ["-y", JIANYING_CONNECTOR_PACKAGE + "@" + JIANYING_CONNECTOR_VERSION],
      enabled: false,
    });
    expect((fx.api.mock.calls[3]![1] as { body?: string }).body).toBe(JSON.stringify({ enabled: true }));
    expect(fx.load).toHaveBeenCalledTimes(2);
    expect(fx.load).toHaveBeenLastCalledWith(true);
  });

  it("keeps the connector disabled and returns the vendor's real error when the probe fails", async () => {
    fx.load.mockResolvedValueOnce([{ name: JIANYING_SERVER_NAME, enabled: false }]);
    fx.api.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === "/api/mcp/servers/jianying/test") return { ok: false, error: "client_upgrade_required", code: "client_upgrade_required" };
      if (path === "/api/mcp/servers/jianying" && options?.method === "PATCH" && String((options as { body?: string }).body).includes("true")) throw new Error("must not enable a failed connector");
      throw new Error("unexpected " + path);
    });

    await expect(connectJianying()).resolves.toEqual({ ok: false, error: "client_upgrade_required", code: "client_upgrade_required" });
    expect(fx.api.mock.calls.some((call) => (call[1] as { method?: string } | undefined)?.method === "PATCH")).toBe(false);
  });

  it("reports a missing npx runtime before saving anything", async () => {
    fx.load.mockResolvedValueOnce([]);
    fx.api.mockImplementation(async (path: string) => {
      if (path === "/api/mcp/runtime-check") return { ok: false, code: "runtime-missing", error: "npx not found" };
      throw new Error("unexpected " + path);
    });
    await expect(connectJianying()).resolves.toEqual({ ok: false, error: "npx not found" });
    expect(fx.api).toHaveBeenCalledTimes(1);
  });

  it("probeJianying returns ok only on a real successful handshake", async () => {
    fx.api.mockResolvedValueOnce({ ok: true });
    await expect(probeJianying()).resolves.toEqual({ ok: true });
    fx.api.mockResolvedValueOnce({ ok: false, reason: "timeout" });
    await expect(probeJianying()).resolves.toEqual({ ok: false, error: "timeout" });
    fx.api.mockRejectedValueOnce(new Error("socket closed"));
    await expect(probeJianying()).resolves.toEqual({ ok: false, error: "socket closed" });
  });
});
