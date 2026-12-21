import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { domesticLiveProvider } from "../shared/live-providers.ts";
import { DomesticLiveCalls } from "./live/live-domestic-call.ts";
import type { DomesticEvent, DomesticSession, DomesticSessionConfig } from "./live/live-domestic.ts";

const config: DomesticSessionConfig = {
  provider: "doubao-realtime", endpoint: "wss://gw.example/api/v1/realtime/volc-realtime", model: "Doubao-Seed-Realtime-1.0", key: "mb-gateway-key",
};
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

describe("the renderer → local Node call bridge", () => {
  let calls: DomesticLiveCalls | null = null;
  let server: Server | null = null;
  let client: WebSocket | null = null;
  afterEach(async () => {
    try { client?.terminate(); } catch { /* already closed */ }
    calls?.close();
    await new Promise<void>((resolve) => { if (server?.listening) server.close(() => resolve()); else resolve(); });
    calls = null; server = null; client = null;
  });

  it("keeps raw binary microphone PCM, never forwards camera/video envelopes in this audio-only release, and relays turn events", async () => {
    let emit: ((event: DomesticEvent) => void) | null = null;
    const sendPcm = vi.fn();
    const sendVideoFrame = vi.fn((_jpeg: Buffer) => true);
    const acknowledgePlayed = vi.fn();
    const interrupt = vi.fn();
    const close = vi.fn();
    const fake: DomesticSession = {
      provider: domesticLiveProvider("doubao-realtime")!, endpoint: config.endpoint!, model: "1.3.0.0",
      sendPcm, sendVideoFrame, acknowledgePlayed, completeReply: vi.fn(), interrupt, commentary: vi.fn(), thinking: vi.fn(), cancelDelegation: vi.fn(), close,
    };
    calls = new DomesticLiveCalls({ open: async (_config, onEvent) => { emit = onEvent; return fake; } });
    server = createServer();
    server.on("upgrade", (request, socket, head) => calls!.accept({ req: request, socket: socket as Socket, head }, config, { botId: "b1", threadId: "t1" }));
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/live/domestic?botId=b1&threadId=t1`);
    client = ws;
    const received: Array<{ text: string; binary: boolean; bytes?: Buffer }> = [];
    ws.on("message", (data, isBinary) => {
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      received.push(isBinary ? { binary: true, text: "", bytes: Buffer.from(buffer) } : { binary: false, text: buffer.toString("utf8") });
    });
    await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
    await vi.waitFor(() => expect(emit).toBeTypeOf("function"));

    // Downstream: driver events become the page's existing kinds, with capability flags the page can trust.
    emit!({ kind: "ready", session: "s1" });
    emit!({ kind: "audio", pcm: Buffer.from([1, 2, 3, 4]) });
    emit!({ kind: "speaking" });
    emit!({ kind: "transcript", role: "assistant", text: "你好" });
    emit!({ kind: "listening" });
    emit!({ kind: "interrupted" });
    await vi.waitFor(() => expect(received).toHaveLength(6));
    expect(received[0]!.binary).toBe(false);
    const ready = JSON.parse(received[0]!.text);
    expect(ready).toEqual({ kind: "ready", provider: expect.stringContaining("Realtime"), inputRate: 16000, outputRate: 24000 });
    // Audio-only release: the bridge does not advertise or accept camera video.
    expect(ready).not.toHaveProperty("video");
    expect(received[1]!.binary).toBe(true);
    expect(received[1]!.bytes).toEqual(Buffer.from([1, 2, 3, 4]));
    const json = received.slice(2).map((frame) => JSON.parse(frame.text));
    expect(json).toEqual([
      { kind: "speaking" },
      { kind: "transcript", role: "assistant", text: "你好" },
      { kind: "listening" },
      { kind: "interrupted" },
    ]);
    // Nothing downstream is ever base64-encoded or wrapped in vendor events.
    expect(received.some((frame) => frame.text.includes("response.output_audio"))).toBe(false);

    // Upstream legacy binary frame: still raw microphone PCM, unchanged.
    const pcm = Buffer.from([0x34, 0x12, 0xfe, 0xff]);
    ws.send(pcm);
    await vi.waitFor(() => expect(sendPcm).toHaveBeenCalledTimes(1));
    expect(Buffer.isBuffer(sendPcm.mock.calls[0]![0])).toBe(true);
    expect(sendPcm.mock.calls[0]![0].equals(pcm)).toBe(true);
    expect(sendVideoFrame).not.toHaveBeenCalled();

    // Camera/video envelopes are deliberately NOT handled in this audio-only release, even for a valid JPEG.
    ws.send(JSON.stringify({ type: "video.frame", mime: "image/jpeg", image: jpeg.toString("base64") }));
    // The bridge never lets the page speak vendor events or smuggle other media either.
    ws.send(JSON.stringify({ type: "input_image_buffer.append", event_id: "event_2", image: jpeg.toString("base64"), frame_id: "frame_1" }));
    ws.send(JSON.stringify({ type: "input_audio_buffer.append", audio: jpeg.toString("base64") }));
    ws.send(JSON.stringify({ type: "video.frame", mime: "image/png", image: jpeg.toString("base64") }));
    ws.send(JSON.stringify({ type: "video.frame", mime: "image/jpeg", image: Buffer.from("plain text").toString("base64") }));
    ws.send(JSON.stringify({ type: "video.frame", mime: "image/jpeg", image: 42 }));
    ws.send("not json");
    // A control message behind them fences the ordering on the same socket.
    ws.send(JSON.stringify({ type: "ack", context: { runId: "r", turnId: "t", chunkId: "c" } }));
    await vi.waitFor(() => expect(acknowledgePlayed).toHaveBeenCalledTimes(1));
    expect(acknowledgePlayed).toHaveBeenCalledWith({ runId: "r", turnId: "t", chunkId: "c" });
    expect(sendVideoFrame).not.toHaveBeenCalled();
    expect(sendPcm).toHaveBeenCalledTimes(1);

    ws.send(JSON.stringify({ type: "interrupt" }));
    await vi.waitFor(() => expect(interrupt).toHaveBeenCalledTimes(1));
    ws.send(JSON.stringify({ type: "close" }));
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(received.at(-1)?.text).toContain('"kind":"ended"'));
    ws.close();
  });
});
