import { describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Upgrades } from "./upgrades.ts";
import type { RouteContext } from "./table.ts";
import { createLiveDomesticRoutes, DOMESTIC_LIVE_PATH, type LiveDomesticRouteDeps } from "./live-domestic.ts";
import type { DomesticSessionConfig } from "../live/live-domestic.ts";

const config = { provider: "mengbot", endpoint: "", model: "", key: "k", voice: "", instructions: "" } as DomesticSessionConfig;

function harness(configResult: DomesticSessionConfig | null = config) {
  const releases: number[] = [];
  const pending = { socket: {}, head: Buffer.alloc(0), release: () => releases.push(1) };
  const routes: Array<(path: string) => boolean> = [];
  const cfg = vi.fn((_botId: string | null, _threadId: string, _manualVideo?: "camera" | "desktop") => configResult);
  const accept = vi.fn();
  const deps = { upgrades: { route: (owns: (path: string) => boolean) => routes.push(owns), pending: () => pending } as unknown as Upgrades, config: cfg, accept } as LiveDomesticRouteDeps;
  const handler = createLiveDomesticRoutes(deps);
  const call = async (url: string) => {
    let status = 0; let body: unknown;
    const json = (_res: ServerResponse, nextStatus: number, nextBody: unknown) => { status = nextStatus; body = nextBody; return { status: nextStatus, body: nextBody }; };
    const args = { req: { url, method: "GET", headers: {} } as IncomingMessage, res: {} as ServerResponse, path: DOMESTIC_LIVE_PATH, method: "GET", json } as unknown as RouteContext;
    await handler(args);
    return { status, body };
  };
  return { call, cfg, accept, releases, routes, pending };
}

describe("domestic bridge route: per-call manual video request", () => {
  it("passes only an exact camera/desktop query value to config, never persists it, and accepts the upgrade", async () => {
    const run = harness();
    expect(run.routes.some((owns) => owns(DOMESTIC_LIVE_PATH))).toBe(true);
    expect(await run.call("/api/live/domestic?botId=b1&threadId=t1&video=desktop")).toEqual({ status: 0, body: undefined });
    expect(run.cfg).toHaveBeenLastCalledWith("b1", "t1", "desktop");
    expect(run.accept).toHaveBeenCalledTimes(1);
    expect(run.accept.mock.calls[0]![1]).toBe(config);
    expect(run.accept.mock.calls[0]![2]).toEqual({ botId: "b1", threadId: "t1" });
    expect(run.releases).toHaveLength(1);
    await run.call("/api/live/domestic?botId=b1&threadId=t1&video=camera");
    expect(run.cfg).toHaveBeenLastCalledWith("b1", "t1", "camera");
    await run.call("/api/live/domestic?botId=b1&threadId=t1");
    expect(run.cfg).toHaveBeenLastCalledWith("b1", "t1", undefined);
    // Arbitrary values (model ids, URLs, keys, capitalisation, duplicates) are not accepted as a video source.
    for (const raw of ["screen", "Camera", "desktop%20x", "https%3A%2F%2Fevil.test", "desktop.camera", ""]) {
      await run.call("/api/live/domestic?botId=b1&threadId=t1&video=" + raw);
      expect(run.cfg).toHaveBeenLastCalledWith("b1", "t1", undefined);
    }
    await run.call("/api/live/domestic?botId=b1&threadId=t1&video=camera&video=desktop");
    expect(run.cfg).toHaveBeenLastCalledWith("b1", "t1", "camera"); // URLSearchParams.get = first only, still a fixed known name
  });

  it("returns a clear 409 without releasing/accepting when manual video cannot resolve, and keeps the old message for pure voice", async () => {
    const run = harness(null);
    const manual = await run.call("/api/live/domestic?botId=b1&threadId=t1&video=desktop");
    expect(manual.status).toBe(409);
    expect(manual.body).toEqual({ error: "视频通话线路当前不可用；请保持纯语音通话。" });
    expect(run.accept).not.toHaveBeenCalled();
    expect(run.releases).toHaveLength(0);
    const pure = await run.call("/api/live/domestic?botId=b1&threadId=t1");
    expect(pure.status).toBe(409);
    expect((pure.body as { error: string }).error).toContain("China-hosted provider");
  });

  it("still requires botId and threadId and rejects non-GET without calling config", async () => {
    const run = harness();
    expect((await run.call("/api/live/domestic?video=desktop")).status).toBe(400);
    expect(run.cfg).toHaveBeenLastCalledWith(null, "", "desktop");
    expect(run.releases).toHaveLength(0);
    let status = 0;
    const args = { req: { url: "/api/live/domestic", method: "POST", headers: {} } as IncomingMessage, res: {} as ServerResponse, path: DOMESTIC_LIVE_PATH, method: "POST", json: (_r: ServerResponse, s: number) => { status = s; } } as unknown as RouteContext;
    await createLiveDomesticRoutes({ upgrades: { route: () => {}, pending: () => undefined } as unknown as Upgrades, config: run.cfg, accept: run.accept })(args);
    expect(status).toBe(405);
    expect(run.accept).not.toHaveBeenCalled();
  });
});
