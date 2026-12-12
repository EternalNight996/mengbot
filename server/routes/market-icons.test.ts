import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMarketIconRoute } from "./market-icons.ts";
import { PASS } from "./table.ts";

const dirs: string[] = [];
function setup(fetcher: typeof fetch) {
  const dataDir = mkdtempSync(join(tmpdir(), "mengbot-icons-"));
  dirs.push(dataDir);
  let clock = 0;
  const route = createMarketIconRoute({ dataDir, fetcher, now: () => (clock += 1_000) });
  const res = { headers: {} as Record<string, string>, body: Buffer.alloc(0) as Buffer<ArrayBufferLike>, writeHead(_status: number, headers: Record<string, string>) { this.headers = headers; }, end(body: Buffer<ArrayBufferLike>) { this.body = body; } };
  const call = (query: string) => route({
    req: {}, res, url: new URL("http://127.0.0.1:1/api/market/icon" + query), path: "/api/market/icon", method: "GET", auth: {},
    json: (_res: unknown, status: number, body: unknown) => ({ status, body }),
  } as never);
  return { route, res, call, dataDir };
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("GET /api/market/icon", () => {
  it("fetches an app's icon once and serves the stored copy after that", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { status: 200, headers: { "content-type": "image/png" } }));
    const { call, res } = setup(fetcher);
    await call("?kind=apps&id=feishu");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.body.length).toBe(4);
    await call("?kind=apps&id=feishu");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("uses the community avatar a workflow or staff template shows on its page", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/svg+xml" } }));
    const { call } = setup(fetcher);
    await call("?kind=workflows&id=ao-wf-001");
    expect(fetcher).toHaveBeenCalledWith("https://market.mengbot.com.cn/assets/avatars/academic-study-planner.svg", expect.anything());
  });

  it("folds an MCP id into the market's asset name", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } }));
    const { call } = setup(fetcher);
    await call("?kind=mcp&id=" + encodeURIComponent("@modelcontextprotocol/fetch"));
    expect(fetcher).toHaveBeenCalledWith("https://market.mengbot.com.cn/assets/icons/mcp/_modelcontextprotocol_fetch.png", expect.anything());
  });

  it("declines other paths and refuses a kind the market does not icon", async () => {
    const { route, call } = setup(async () => new Response(null, { status: 404 }));
    expect(await route({ path: "/api/config", method: "GET" } as never)).toBe(PASS);
    expect(await call("?kind=skills&id=playwright-cli")).toEqual({ status: 400, body: { error: expect.any(String) } });
  });

  it("remembers a missing icon for the session instead of asking again", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 404 }));
    const { call } = setup(fetcher);
    expect(await call("?kind=apps&id=missing")).toEqual({ status: 404, body: { error: "no icon" } });
    await call("?kind=apps&id=missing");
    // Each app asks about .ico and then .png; the missing answer is then cached.
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
