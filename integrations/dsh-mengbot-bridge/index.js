// Token-protected loopback bridge running inside the DeepSeek Harness Host.
// It creates ordinary workspaces/sessions through the official services so the native GUI shows the live turn.
import http from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const name = "mengbot-bridge";
export const inject = ["sessionController", "workspaceRegistry"];

const json = (res, status, body) => {
  const bytes = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": bytes.length, "cache-control": "no-store" });
  res.end(bytes);
};
const bearer = (req, token) => {
  const got = String(req.headers.authorization ?? "");
  const want = "Bearer " + token;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
};
const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on("data", (chunk) => { size += chunk.length; if (size > 512 * 1024) { reject(new Error("body too large")); req.destroy(); } else chunks.push(chunk); });
  req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  req.on("error", reject);
});
const publicTask = (task) => ({ id: task.id, sessionId: task.sessionId, workspaceId: task.workspaceId, workspacePath: task.workspacePath, title: task.title, status: task.status, createdAt: task.createdAt, startedAt: task.startedAt, finishedAt: task.finishedAt, lastEventType: task.lastEventType, events: task.events.slice(-200) });

export async function apply(ctx, config = {}) {
  const dshHome = config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh");
  const discoveryDir = join(dshHome, "mengbot-bridge");
  const discoveryFile = config.discoveryFile || join(discoveryDir, "bridge.json");
  const workspaceRoot = config.workspaceRoot || join(homedir(), ".mengbot", "dsh-bridge-workspaces");
  const token = randomBytes(32).toString("hex");
  const tasks = new Map();
  const server = http.createServer((req, res) => { void handle(req, res).catch((error) => {
    try { if (!res.headersSent) json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }); else res.end(); } catch {}
  }); });

  const broadcast = (task, event, data) => {
    const frame = "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
    for (const client of task.listeners) { try { client.write(frame); } catch {} }
  };
  const note = (task, type, data) => {
    task.lastEventType = type;
    if (task.events.length < 400) task.events.push({ type, seq: typeof data?.seq === "number" ? data.seq : undefined });
    broadcast(task, "session", { type, ...(typeof data?.seq === "number" ? { seq: data.seq } : {}) });
  };

  ctx.on("agent/status", ({ agent, status }) => {
    const task = tasks.get(agent?.id); if (!task) return;
    if (status === "running") { task.status = "running"; task.startedAt ??= new Date().toISOString(); }
    else if (status === "idle" && task.startedAt) { task.status = "idle"; task.finishedAt = new Date().toISOString(); }
    broadcast(task, "status", { status: task.status });
  }, { global: true });
  ctx.on("session/event", (session, event) => {
    const id = session?.id ?? session?.header?.id;
    const task = tasks.get(id); if (!task || !event) return;
    note(task, String(event.type ?? "event"), event);
  }, { global: true });
  ctx.on("agent/assistant-stream", ({ agent, frame }) => {
    const task = tasks.get(agent?.id); if (!task || !frame) return;
    broadcast(task, "assistant-stream", { frame });
  }, { global: true });

  const handle = async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/v1/health") return json(res, 200, { ok: true, name, version: 1, pid: process.pid });
    if (!bearer(req, token)) return json(res, 401, { ok: false, error: "unauthorized" });
    if (req.method === "POST" && url.pathname === "/v1/tasks") {
      let input; try { input = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, error: "invalid JSON body" }); }
      const prompt = typeof input?.prompt === "string" ? input.prompt.trim() : "";
      if (!prompt) return json(res, 400, { ok: false, error: "prompt must be non-empty" });
      const title = typeof input.title === "string" && input.title.trim() ? input.title.trim().slice(0, 80) : undefined;
      const stamp = new Date().toISOString().replace(/[^0-9TZ]/g, "");
      const folder = "mengbot-" + stamp + "-" + randomBytes(3).toString("hex");
      const workspacePath = join(workspaceRoot, folder);
      await mkdir(workspacePath, { recursive: true });
      const workspace = await ctx.workspaceRegistry.create(workspacePath, title || folder);
      const created = await ctx.sessionController.create({ workspaceId: workspace.id });
      const task = { id: created.sessionId, sessionId: created.sessionId, workspaceId: workspace.id, workspacePath, title: title || folder, status: "accepted", createdAt: new Date().toISOString(), listeners: new Set(), events: [] };
      tasks.set(task.id, task);
      const requestId = "mengbot-" + randomUUID();
      try {
        await ctx.sessionController.prompt({ requestId, sessionId: created.sessionId, mode: "queue", content: [{ type: "text", text: prompt }], clientTimeZone: "Asia/Shanghai" }, AbortSignal.timeout(20_000));
        return json(res, 202, { ok: true, task: publicTask(task) });
      } catch (error) {
        task.status = "failed"; task.error = error instanceof Error ? error.message : String(error);
        return json(res, 500, { ok: false, error: task.error, task: publicTask(task) });
      }
    }
    const match = /^\/v1\/tasks\/([^/]+)(?:\/(events|wait|cancel))?$/.exec(url.pathname);
    if (match) {
      const task = tasks.get(decodeURIComponent(match[1] ?? "")); if (!task) return json(res, 404, { ok: false, error: "task not found" });
      const action = match[2];
      if (req.method === "GET" && action === "events") {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
        res.write("event: snapshot\ndata: " + JSON.stringify(publicTask(task)) + "\n\n");
        task.listeners.add(res); req.on("close", () => { task.listeners.delete(res); });
        return;
      }
      if (req.method === "GET" && action === "wait") {
        const timeoutMs = Math.max(1, Math.min(120_000, Number(url.searchParams.get("timeoutMs")) || 30_000));
        try { const value = await ctx.sessionController.wait({ sessionId: task.sessionId, timeoutMs }, AbortSignal.timeout(timeoutMs + 5_000)); return json(res, 200, { ok: true, value }); }
        catch (error) { return json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }); }
      }
      if (req.method === "POST" && action === "cancel") {
        try { return json(res, 200, { ok: true, value: ctx.sessionController.cancel({ sessionId: task.sessionId }) }); }
        catch (error) { return json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }); }
      }
      if (req.method === "GET" && !action) return json(res, 200, { ok: true, task: publicTask(task) });
      return json(res, 405, { ok: false, error: "method not allowed" });
    }
    return json(res, 404, { ok: false, error: "not found" });
  };

  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(Number(config.port) || 0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("bridge did not bind a loopback port");
  await mkdir(discoveryDir, { recursive: true, mode: 0o700 });
  await writeFile(discoveryFile, JSON.stringify({ v: 1, url: "http://127.0.0.1:" + address.port, token, pid: process.pid, startedAt: new Date().toISOString() }, null, 2) + "\n", { mode: 0o600 });
  ctx.effect(() => async () => { for (const task of tasks.values()) for (const client of task.listeners) { try { client.end(); } catch {} } await new Promise((resolve) => server.close(resolve)); try { await rm(discoveryFile, { force: true }); } catch {} }, "mengbot-bridge.loopback");
  ctx.logger?.info?.("[mengbot-bridge] loopback ready on 127.0.0.1:" + address.port);
}
