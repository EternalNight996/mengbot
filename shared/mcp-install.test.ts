import { describe, expect, it } from "vitest";
import { buildMcpInstallPlan, mcpInstallManifest } from "./mcp-install";
import { MCP_INSTALL_CATALOG } from "./mcp-market-installs";

const manifest = (marketId: string) => mcpInstallManifest(MCP_INSTALL_CATALOG, marketId);

describe("official MCP install manifests", () => {
  it("covers every market catalogue entry exactly once and marks unverifiable ones unavailable", () => {
    const items = Object.values(MCP_INSTALL_CATALOG.items);
    expect(items).toHaveLength(50);
    expect(items.filter((item) => item.status === "ready")).toHaveLength(34);
    expect(items.filter((item) => item.status === "unavailable")).toHaveLength(16);
    const names = items.flatMap((item) => item.status === "ready" ? [item.registryName] : []);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_-]{0,31}$/);
  });

  it("builds a stdio npx server with its fixed args and env, and refuses to guess a missing API key", () => {
    const amap = manifest("@amap/amap-maps");
    expect(buildMcpInstallPlan(amap, {})).toMatchObject({ ok: false, code: "missing-input", missing: ["高德地图 API Key"] });
    const built = buildMcpInstallPlan(amap, { AMAP_MAPS_API_KEY: "  demo-key  " });
    expect(built).toMatchObject({ ok: true, plan: { name: "amap-maps", runtime: { kind: "npx" }, body: { command: "npx", args: ["-y", "@amap/amap-maps-mcp-server"], env: { AMAP_MAPS_API_KEY: "demo-key" } } } });
    expect(JSON.stringify(built)).not.toContain("demo-key  ");
  });

  it("keeps fixed env values for a uvx server and replaces argument placeholders", () => {
    expect(buildMcpInstallPlan(manifest("tencent/10195"), { MYSQL_HOST: "db.local", MYSQL_PORT: "3306", MYSQL_USER: "reader", MYSQL_PASSWORD: "secret", MYSQL_DATABASE: "shop" })).toMatchObject({ ok: true, plan: { name: "mysql", runtime: { kind: "uvx" }, body: { command: "uvx", args: ["--from", "mysql-mcp-server", "mysql_mcp_server"], env: { MYSQL_HOST: "db.local", MYSQL_PORT: "3306", MYSQL_USER: "reader", MYSQL_PASSWORD: "secret", MYSQL_DATABASE: "shop" } } } });
    expect(buildMcpInstallPlan(manifest("MemTensor/MemoryOperatingSystem"), { MEMOS_API_KEY: "k", MEMOS_USER_ID: "u1" })).toMatchObject({ ok: true, plan: { name: "memos-api-mcp", body: { command: "npx", env: { MEMOS_CHANNEL: "MODELSCOPE", MEMOS_API_KEY: "k", MEMOS_USER_ID: "u1" } } } });
    expect(buildMcpInstallPlan(manifest("tencent/10018"), { FIGMA_API_KEY: "figma-token" })).toMatchObject({ ok: true, plan: { name: "figma-developer-mcp", body: { args: ["-y", "figma-developer-mcp", "--figma-api-key=figma-token", "--stdio"] } } });
    expect(buildMcpInstallPlan(manifest("tencent/10019"), { MASTERGO_TOKEN: "mg-token" })).toMatchObject({ ok: true, plan: { body: { args: ["-y", "@mastergo/magic-mcp", "--token=mg-token", "--url=https://mastergo.com"] } } });
  });

  it("builds remote servers with typed headers or a keyed URL and never embeds Authorization in a URL", () => {
    expect(buildMcpInstallPlan(manifest("yorklu/AI_Go_Hotel_MCP"), { ROLLINGGO_API_KEY: "rg-key" })).toMatchObject({ ok: true, plan: { name: "rollinggo-hotel", body: { type: "http", url: "https://mcp.rollinggo.cn/mcp", headers: { Authorization: "Bearer rg-key" } } } });
    expect(buildMcpInstallPlan(manifest("tencent/11803"), { TENCENT_DOCS_TOKEN: "doc-token" })).toMatchObject({ ok: true, plan: { name: "tencent-docs", body: { type: "http", url: "https://docs.qq.com/openapi/mcp", headers: { Authorization: "doc-token" } } } });
    expect(buildMcpInstallPlan(manifest("tencent/11471"), { LBS_KEY: "LBS-KEY-123" })).toMatchObject({ ok: true, plan: { name: "tencent-lbs", body: { type: "http", url: "https://mcp.map.qq.com/mcp?key=LBS-KEY-123&format=0", headers: {} } } });
    expect(buildMcpInstallPlan(manifest("@supabase-community/supabase-mcp"), {})).toMatchObject({ ok: true, plan: { name: "supabase", body: { type: "http", url: "https://mcp.supabase.com/mcp", headers: {} } } });
  });

  it("refuses unavailable manifests and malformed input instead of inventing commands", () => {
    expect(buildMcpInstallPlan(manifest("ths/thsfazhi-law"), {})).toMatchObject({ ok: false, code: "unavailable" });
    expect(buildMcpInstallPlan(manifest("tencent/11602"), {})).toMatchObject({ ok: false, code: "unavailable" });
    expect(buildMcpInstallPlan(undefined, {})).toMatchObject({ ok: false, code: "unavailable" });
    const forged = { status: "ready", registryName: "x", transport: "stdio", runtime: { kind: "npx", label: "x" }, command: "npx", args: ["--token=${MISSING}"], inputs: [], auth: { kind: "none", note: "" }, provenance: { source: "https://example.test", checkedAt: "" } } as const;
    expect(buildMcpInstallPlan(forged as never, {})).toMatchObject({ ok: false, code: "invalid-manifest" });
  });
  it("generated catalog is internally consistent: transports, runtimes, inputs and placeholders", () => {
    expect(MCP_INSTALL_CATALOG.format).toBe("mengbot.mcp.installs");
    expect(MCP_INSTALL_CATALOG.version).toBe(1);
    expect(MCP_INSTALL_CATALOG.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const entries = Object.entries(MCP_INSTALL_CATALOG.items);
    expect(entries).toHaveLength(50);
    const readyKinds = ["npx", "uvx", "docker", "python", "remote"];
    for (const [id, item] of entries) {
      expect(id.trim(), id).not.toBe("");
      if (item.status === "unavailable") { expect(item.reason.trim(), id).not.toBe(""); continue; }
      expect(item.status, id).toBe("ready");
      expect(item.registryName, id).toMatch(/^[a-z][a-z0-9_-]{0,31}$/);
      expect(readyKinds, id).toContain(item.runtime.kind);
      expect(item.runtime.label.trim(), id).not.toBe("");
      expect(["stdio", "http", "sse"], id).toContain(item.transport);
      expect(item.inputs.every((input) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(input.key) && input.label.trim() !== "" && typeof input.required === "boolean"), id).toBe(true);
      expect(new Set(item.inputs.map((input) => input.key)).size, id).toBe(item.inputs.length);
      const templates: string[] = [...(item.args ?? []), ...(item.url ? [item.url] : []), ...Object.values(item.headers ?? {})];
      for (const template of templates) {
        for (const match of template.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) expect(item.inputs.map((input) => input.key), id + " " + match[1]).toContain(match[1]);
      }
      if (item.transport === "stdio") {
        expect(item.runtime.kind, id).not.toBe("remote");
        expect(item.command, id).toBeTruthy();
        expect(item.url, id).toBeUndefined();
      } else {
        expect(item.runtime.kind, id).toBe("remote");
        expect(item.url, id).toMatch(/^https:\/\//);
        expect(item.command, id).toBeUndefined();
      }
    }
  });

  it("substitutes remote URL and header placeholders, trims secrets, and reports missing keys", () => {
    const york = manifest("yorklu/AI_Go_Hotel_MCP");
    const missing = buildMcpInstallPlan(york, {});
    expect(missing).toMatchObject({ ok: false, code: "missing-input", missingKeys: ["ROLLINGGO_API_KEY"] });
    if (!missing.ok && missing.code === "missing-input") expect(missing.missing[0]).toContain("Rolling");
    expect(buildMcpInstallPlan(york, { ROLLINGGO_API_KEY: "  secret-key  " })).toMatchObject({ ok: true, plan: { body: { type: "http", headers: { Authorization: "Bearer secret-key" } } } });
    expect(buildMcpInstallPlan(manifest("tencent/11471"), { LBS_KEY: "lbs-secret" })).toMatchObject({ ok: true, plan: { body: { type: "http", url: "https://mcp.map.qq.com/mcp?key=lbs-secret&format=0", headers: {} } } });
    const optional = manifest("@PsychArch/Jina-AI-MCP-Tools");
    expect(buildMcpInstallPlan(optional, {})).toMatchObject({ ok: true, plan: { body: { env: {} } } });
    expect(buildMcpInstallPlan(optional, { JINA_API_KEY: "jina-secret" })).toMatchObject({ ok: true, plan: { body: { env: { JINA_API_KEY: "jina-secret" } } } });
  });

  it("rejects malformed or unsafe manifests instead of producing a body", () => {
    const base = { status: "ready", registryName: "demo", transport: "stdio", runtime: { kind: "npx", label: "Node.js" }, command: "npx", args: ["-y", "demo-mcp"], inputs: [], auth: { kind: "none", note: "" }, provenance: { source: "https://example.test", checkedAt: "2026-12-25" } };
    const cases: unknown[] = [
      { ...base, registryName: "../bad" },
      { ...base, registryName: "Bad Name" },
      { ...base, runtime: { kind: "ruby", label: "Ruby" } },
      { ...base, transport: "websocket" },
      { ...base, transport: "http" },
      { ...base, runtime: { kind: "remote", label: "Remote" } },
      { ...base, command: "npx; rm -rf /" },
      { ...base, command: "powershell.exe" },
      { ...base, command: "" },
      { ...base, args: ["ok", 3] },
      { ...base, args: ["line1\nline2"] },
      { ...base, env: { "BAD NAME": "x" } },
      { ...base, env: { TOKEN: "line1\nline2" } },
      { ...base, inputs: [{ key: "OK", label: "OK", required: true }, { key: "OK", label: "Again", required: false }] },
      { ...base, inputs: [{ key: "bad-key", label: "Bad", required: true }] },
      { ...base, transport: "http", runtime: { kind: "remote", label: "Remote" }, url: "http://insecure.example/mcp" },
      { ...base, transport: "http", runtime: { kind: "remote", label: "Remote" }, url: "https://user:pass@example.test/mcp" },
      { ...base, transport: "http", runtime: { kind: "remote", label: "Remote" }, url: "https://example.test/mcp", headers: { "Bad Header": "x" } },
      { ...base, transport: "http", runtime: { kind: "remote", label: "Remote" }, url: "https://example.test/mcp", headers: { Authorization: "Bearer ${MISSING}" }, inputs: [] },
      { ...base, transport: "http", runtime: { kind: "remote", label: "Remote" }, url: "https://example.test/mcp", headers: { Authorization: "ok\r\nX-Injected: 1" } },
    ];
    for (const forged of cases) expect(buildMcpInstallPlan(forged as never, {}), JSON.stringify(forged)).toMatchObject({ ok: false, code: "invalid-manifest" });
    expect(buildMcpInstallPlan({ status: "unavailable", reason: "no verified config", provenance: { checkedAt: "2026-12-25" } }, {})).toMatchObject({ ok: false, code: "unavailable" });
  });
});
