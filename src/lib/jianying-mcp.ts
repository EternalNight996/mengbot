// Jianying (剪映专业版) official MCP connector: register / probe / enable it through MengBot's existing MCP
// registry. The vendor package @capcut/jianying-mcp owns the protocol and local bridge discovery; this module
// only pins the package version and reports real results — it never reads Jianying tokens or draft files.
import { api, ApiError } from "@/state/store";
import { loadMcpServers, type McpServerSummary } from "@/lib/mcp-servers";

export const JIANYING_SERVER_NAME = "jianying";
export const JIANYING_CONNECTOR_PACKAGE = "@capcut/jianying-mcp";
// Vendor connector paired with the local Jianying Pro MCP bridge; bump only after a successful read-only smoke run.
export const JIANYING_CONNECTOR_VERSION = "0.8.120";
const JIANYING_CONNECTOR_COMMAND = "npx";
const JIANYING_CONNECTOR_ARGS = ["-y", JIANYING_CONNECTOR_PACKAGE + "@" + JIANYING_CONNECTOR_VERSION];
const JIANYING_PROBE_TIMEOUT_MS = 180_000;

export type JianyingState = "unknown" | "missing" | "disabled" | "enabled";
export interface JianyingResult {
  ok: boolean;
  error?: string;
  code?: string;
}

/** Reads the connector s state from the host's MCP server list; no second store of truth. */
export function jianyingStateFromServers(servers: readonly Pick<McpServerSummary, "name" | "enabled">[] | null | undefined): JianyingState {
  if (!servers) return "unknown";
  const server = servers.find((candidate) => candidate.name === JIANYING_SERVER_NAME);
  if (!server) return "missing";
  return server.enabled ? "enabled" : "disabled";
}

function errorDetail(error: unknown): string {
  if (error instanceof ApiError) {
    const said = error.rawMessage?.trim() || error.message?.trim();
    return said ? "HTTP " + error.status + ": " + said : "HTTP " + error.status;
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return String(error);
}

interface JianyingProbeReply {
  ok?: boolean;
  error?: string;
  reason?: string;
  code?: string;
  runtime?: string;
  auth?: string;
}

/** POST /api/mcp/servers/jianying/test — real MCP handshake + list of Jianying tools, no fallback. */
export async function probeJianying(): Promise<JianyingResult> {
  try {
    const reply = await api<JianyingProbeReply>("/api/mcp/servers/" + JIANYING_SERVER_NAME + "/test", {
      method: "POST", timeoutMs: JIANYING_PROBE_TIMEOUT_MS,
    });
    if (reply && reply.ok === true) return { ok: true };
    const error = typeof reply?.error === "string" && reply.error.trim()
      ? reply.error.trim()
      : typeof reply?.reason === "string" && reply.reason.trim() ? reply.reason : "probe_failed";
    return { ok: false, error, ...(typeof reply?.code === "string" ? { code: reply.code } : {}) };
  } catch (error) {
    return { ok: false, error: errorDetail(error) };
  }
}

/**
 * Save (only when absent), probe, then enable the official connector. The server stays saved but disabled when the
 * probe fails, so a failed attempt is never reported or used as connected. Mirrors the market MCP install flow.
 */
export async function connectJianying(): Promise<JianyingResult> {
  try {
    const servers = await loadMcpServers(true);
    const existing = servers.find((candidate) => candidate.name === JIANYING_SERVER_NAME);
    if (!existing) {
      const runtime = await api<{ ok?: boolean; error?: string; runtime?: string; code?: string }>("/api/mcp/runtime-check", {
        method: "POST", body: JSON.stringify({ command: JIANYING_CONNECTOR_COMMAND }), timeoutMs: 15_000,
      }).catch((error: unknown) => ({ ok: false, error: errorDetail(error) }));
      if (!runtime || runtime.ok !== true) return { ok: false, error: runtime?.error || "npx is not available" };
      await api("/api/mcp/servers", {
        method: "POST",
        body: JSON.stringify({ name: JIANYING_SERVER_NAME, command: JIANYING_CONNECTOR_COMMAND, args: JIANYING_CONNECTOR_ARGS, enabled: false }),
        timeoutMs: 30_000,
      });
    }
    const probe = await probeJianying();
    if (!probe.ok) return probe;
    await api("/api/mcp/servers/" + JIANYING_SERVER_NAME, {
      method: "PATCH", body: JSON.stringify({ enabled: true }), timeoutMs: 20_000,
    });
    await loadMcpServers(true);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorDetail(error) };
  }
}
