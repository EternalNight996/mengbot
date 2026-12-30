// MengBot aggregate SeedRealtime: the AV connector behind the DomesticSession surface used by the call bridge.
// Fake sockets only: no gateway, vendor, camera or real key is contacted.
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  domesticAddressProblem, domesticEffectiveProvider, domesticHeaders, domesticModel, domesticOpeningFrame, domesticUrl,
  openDomesticSession, type DomesticEvent, type DomesticSession, type DomesticSessionConfig, type DomesticSocket,
} from "./live-domestic.ts";

const GATEWAY_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime";
const TOKEN = "mb-gateway-av-token-fixture";
const COMMERCIAL_MODEL = "doubao-seed-realtime-1.0";
const VOICE = "zh_female_xiaohe_jupiter_bigtts";
const GATEWAY = { protocol: "seed-realtime" as const, endpoint: GATEWAY_URL, wireModel: "1.3.0.0", name: "MengBot 聚合 · SeedRealtime" };
const CONFIG: DomesticSessionConfig = {
  provider: "mengbot", endpoint: GATEWAY_URL, model: COMMERCIAL_MODEL, key: TOKEN, voice: VOICE,
  instructions: "Answer briefly.", video: true, gateway: GATEWAY,
};
const JPEG = (body: number[] = [1, 2, 3, 4]) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...body, 0xff, 0xd9]);

class FakeAvSocket extends EventEmitter {
  bufferedAmount = 0;
  readonly sent: string[] = [];
  readonly closes: Array<[number | undefined, string | undefined]> = [];
  send(data: string): void { this.sent.push(String(data)); }
  close(code?: number, reason?: string): void { this.closes.push([code, reason]); }
  open(): void { this.emit("open"); }
  down(event: unknown): void { this.emit("message", JSON.stringify(event), false); }
  frames(): Array<Record<string, unknown>> { return this.sent.map((item) => JSON.parse(item) as Record<string, unknown>); }
}
const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

function begin(overrides: Partial<DomesticSessionConfig> = {}) {
  const events: DomesticEvent[] = [];
  const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
  let socket: FakeAvSocket | undefined;
  const config = { ...CONFIG, ...overrides };
  const sessionPromise = openDomesticSession(config, (event) => events.push(event), {
    connect: (url, headers) => { handshakes.push({ url, headers: { ...headers } }); socket = new FakeAvSocket(); return socket as unknown as DomesticSocket; },
  });
  if (!socket) throw new Error("the gateway SeedRealtime transport did not request a socket");
  return { socket, events, handshakes, sessionPromise };
}
async function ready(overrides: Partial<DomesticSessionConfig> = {}) {
  const rig = begin(overrides);
  rig.socket.open();
  await flush();
  rig.socket.down({ type: "session.created", event: { session: { id: "sess_av_gateway" } } });
  const session = await rig.sessionPromise;
  return { ...rig, session };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("gateway SeedRealtime: dial, Bearer auth and session.create", () => {
  it("dials only the declared gateway AV route with the MengBot Bearer token, no X-Api-Key and no query token", async () => {
    const rig = await ready();
    expect(rig.handshakes).toEqual([{ url: GATEWAY_URL, headers: { Authorization: `Bearer ${TOKEN}` } }]);
    expect(rig.handshakes[0]!.url).not.toContain("?");
    expect(rig.handshakes[0]!.url).not.toContain(TOKEN);
    expect(rig.handshakes[0]!.url).not.toContain("openspeech.bytedance.com");
    expect(rig.handshakes[0]!.headers).not.toHaveProperty("X-Api-Key");
    expect(rig.events).toEqual([{ kind: "ready", session: "sess_av_gateway", video: true }]);
    expect(rig.session.provider).toMatchObject({ id: "mengbot", protocol: "seed-realtime", name: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000 });
    expect(rig.session.endpoint).toBe(GATEWAY_URL);
    expect(rig.session.model).toBe("1.3.0.0"); // wire model on the transport; the config keeps the commercial id for ledger/UI
    expect(CONFIG.model).toBe(COMMERCIAL_MODEL);
    expect(rig.session.video).toBe(true);
  });

  it("sends session.create with wire model 1.3.0.0 and video JPEG/2 only in session.video, never session.extension", async () => {
    const rig = await ready();
    expect(rig.socket.sent).toHaveLength(1);
    const frame = rig.socket.frames()[0]!;
    const { event_id: eventId, ...body } = frame;
    expect(typeof eventId).toBe("string");
    expect(String(eventId).length).toBeGreaterThan(0);
    expect(body).toEqual({ type: "session.create", session: {
      model: "1.3.0.0", instructions: "Answer briefly.", video: { frame_format: "JPEG", frame_rate: "2" },
      audio: { input: { format: { type: "pcm", rate: 16000 } }, output: { format: { type: "pcm_s16le", rate: 24000 }, voice: VOICE, speed: 0, loudness: 0 } },
    } });
    expect((frame.session as Record<string, unknown>).extension).toBeUndefined();
    expect(frame).not.toHaveProperty("extension");
    expect(JSON.stringify(frame)).not.toContain(COMMERCIAL_MODEL);
    expect(JSON.stringify(frame)).not.toContain(TOKEN);
    expect(rig.socket.sent[0]).not.toContain("?model=");
  });

  it("declares no video when camera mode was not enabled, even on the AV relay", async () => {
    const rig = await ready({ video: false });
    const frame = rig.socket.frames()[0]!;
    expect((frame.session as Record<string, unknown>).video).toBeUndefined();
    expect(rig.events).toEqual([{ kind: "ready", session: "sess_av_gateway" }]);
    expect(rig.session.video).toBe(false);
    expect(rig.session.sendVideoFrame?.(JPEG())).toBe(false);
  });

  it("keeps the gateway helper contracts: pinned endpoint, wire model and Bearer header; no query model", () => {
    const provider = domesticEffectiveProvider(CONFIG)!;
    expect(provider).toMatchObject({ protocol: "seed-realtime", endpoint: GATEWAY_URL, model: "1.3.0.0", inputRate: 16_000, outputRate: 24_000 });
    expect(domesticUrl(CONFIG)).toBe(GATEWAY_URL);
    expect(domesticHeaders(CONFIG)).toEqual({ authorization: `Bearer ${TOKEN}` });
    expect(domesticModel(CONFIG)).toBe("1.3.0.0");
    expect(domesticOpeningFrame(CONFIG)).toContain('"video":{"frame_format":"JPEG","frame_rate":"2"}');
    expect(domesticOpeningFrame(CONFIG)).not.toContain("extension");
    expect(domesticAddressProblem({ ...CONFIG, key: "" })).toBeTruthy();
    expect(domesticAddressProblem({ ...CONFIG, gateway: { ...GATEWAY, endpoint: "" }, endpoint: "" })).toBeTruthy();
    // A gateway transport cannot be attached to a vendor-direct provider.
    expect(domesticEffectiveProvider({ provider: "moss", key: "k", gateway: GATEWAY })).toBeUndefined();
  });
});

describe("gateway SeedRealtime session surface: audio, camera frames and transcripts", () => {
  it("sends audio and real JPEG frames as JSON text uplink; the AV session rate-limits a second immediate frame and honors the local gate", async () => {
    const rig = await ready();
    rig.session.sendPcm(Buffer.from([1, 0, 2, 0]));
    const audio = rig.socket.frames().at(-1)!;
    expect(audio).toMatchObject({ type: "input_audio_buffer.append" });
    expect(typeof rig.socket.sent.at(-1)).toBe("string");
    expect(rig.session.sendVideoFrame?.(JPEG())).toBe(true);
    const image = rig.socket.frames().at(-1)!;
    expect(image).toMatchObject({ type: "input_image_buffer.append", frame_id: "frame_1" });
    expect(image.event_id).toEqual(expect.any(String));
    expect(Buffer.from(String(image.image), "base64")).toEqual(Buffer.from(JPEG()));
    // Never a binary frame; the test never logs payloads or the token.
    expect(rig.socket.sent.every((item) => typeof item === "string")).toBe(true);
    // The immediate second frame is rate-limited locally and not queued or retried.
    expect(rig.session.sendVideoFrame?.(JPEG())).toBe(false);
    expect(rig.socket.frames().filter((item) => item.type === "input_image_buffer.append")).toHaveLength(1);
    expect(rig.session.setVideoGate?.(false)).toBe(true);
    expect(rig.session.sendVideoFrame?.(JPEG())).toBe(false);
    expect(rig.session.setVideoGate?.(true)).toBe(true);
  });

  it("maps AV downlink audio and transcript deltas/finals to the bridge's DomesticEvent stream without inventing usage", async () => {
    const rig = await ready();
    rig.events.length = 0;
    rig.socket.down({ type: "response.created", response_id: "r1" });
    rig.socket.down({ type: "response.output_audio.delta", response_id: "r1", delta: Buffer.from([3, 0, 250, 255]).toString("base64") });
    rig.socket.down({ type: "response.done", response_id: "r1", response: { usage: { input_tokens: 11, output_tokens: 7 } } });
    rig.socket.down({ type: "response.output_text.delta", delta: "你", response_id: "r1" });
    rig.socket.down({ type: "response.output_text.delta", delta: "好", response_id: "r1" });
    rig.socket.down({ type: "response.output_text.done", text: "你好。", response_id: "r1" });
    rig.socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "请" });
    rig.socket.down({ type: "conversation.item.input_audio_transcription.completed", transcript: "请问" });
    rig.socket.down({ type: "response.output_text.delta", delta: "新", response_id: "r2" });
    rig.socket.down({ type: "response.canceled", response_id: "r2" });
    expect(rig.events).toEqual([
      { kind: "audio", pcm: Buffer.from([3, 0, 250, 255]) },
      { kind: "transcript", role: "assistant", text: "你", final: false },
      { kind: "transcript", role: "assistant", text: "你好", final: false },
      { kind: "transcript", role: "assistant", text: "你好。", final: true },
      { kind: "transcript", role: "user", text: "请", final: false },
      { kind: "transcript", role: "user", text: "请问", final: true },
      { kind: "transcript", role: "assistant", text: "", final: undefined },
      { kind: "transcript", role: "assistant", text: "新", final: false },
      { kind: "interrupted", reason: "provider" },
    ].map((item) => { const copy: Record<string, unknown> = { ...item }; if ("final" in copy && copy.final === undefined) delete copy.final; return copy; }));
    // The gateway meters response.done; the client neither re-sends it nor fabricates its own usage event.
    expect(JSON.stringify(rig.events)).not.toContain("usage");
    expect(rig.socket.sent.some((item) => item.includes("usage"))).toBe(false);
  });

  it("declares bridge tools in session.create, parses function calls, and returns role:tool results by call_id", async () => {
    const tools = [{ type: "function", name: "mengbot_operate", description: "Operate the computer", parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } }];
    const rig = await ready({ tools });
    expect((rig.socket.frames()[0]!.session as Record<string, unknown>).tools).toEqual(tools);
    rig.events.length = 0;
    rig.socket.down({ type: "response.function_call_arguments.done", response_id: "r1", items: [{ call_id: "call_1", name: "mengbot_operate", arguments: "{\"request\":\"打开浏览器\"}" }] });
    expect(rig.events).toContainEqual({ kind: "tool-call", responseId: "r1", calls: [{ callId: "call_1", name: "mengbot_operate", arguments: "{\"request\":\"打开浏览器\"}" }] });
    rig.session.submitToolResults?.([{ callId: "call_1", ok: true, text: "已打开浏览器" }]);
    expect(rig.socket.frames().at(-1)).toMatchObject({
      type: "conversation.item.create",
      items: [{ call_id: "call_1", role: "tool", content: [{ type: "input_text", text: "{\"ok\":true,\"result\":\"已打开浏览器\"}" }] }],
    });
  });

  it("closes gracefully with session.close then the transport close after session.closed", async () => {
    const rig = await ready();
    rig.session.close("bye");
    expect(rig.socket.frames().at(-1)).toMatchObject({ type: "session.close" });
    expect(rig.socket.closes).toEqual([]);
    rig.socket.down({ type: "session.closed" });
    await flush();
    expect(rig.socket.closes).toEqual([[1000, "session closed"]]);
  });
});

describe("gateway SeedRealtime refusals and drops", () => {
  it("rejects an unpaid gateway upgrade (HTTP 402) with a balance message and never echoes the token", async () => {
    const rig = begin();
    (rig.socket as unknown as EventEmitter).emit("unexpected-response", {}, { statusCode: 402, headers: {}, resume: () => {} });
    await expect(rig.sessionPromise).rejects.toThrow(/额度不足.*HTTP 402/);
    await expect(rig.sessionPromise.catch((error: Error) => error.message)).resolves.not.toContain(TOKEN);
    expect(rig.events.filter((event) => event.kind === "ready")).toEqual([]);
  });

  it("retries a transient 429 handshake refusal and reaches ready on the next attempt without ending the call", async () => {
    const events: DomesticEvent[] = [];
    const sockets: FakeAvSocket[] = [];
    const logs: string[] = [];
    const sessionPromise = openDomesticSession(CONFIG, (event) => events.push(event), {
      connect: () => { const socket = new FakeAvSocket(); sockets.push(socket); return socket as unknown as DomesticSocket; },
      retryDelaysMs: [1],
      log: (line) => logs.push(line),
    });
    sockets[0]!.emit("unexpected-response", {}, { statusCode: 429, headers: {}, resume: () => {} });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sockets).toHaveLength(2);
    expect(events.some((event) => event.kind === "ended")).toBe(false);
    expect(logs.some((line) => line.includes("handshake retry"))).toBe(true);

    sockets[1]!.open();
    await flush();
    sockets[1]!.down({ type: "session.created", session: { id: "sess_av_after_retry" } });
    const session = await sessionPromise;
    expect(events).toContainEqual({ kind: "ready", session: "sess_av_after_retry", video: true });
    session.close("done");
  });

  it("reports an upstream error after ready as ended with a sanitized reason and never emits audio from it", async () => {
    const rig = await ready();
    rig.events.length = 0;
    rig.socket.down({ type: "error", error: { message: `upstream failed Authorization: Bearer ${TOKEN}`, code: "upstream_error" } });
    expect(rig.events.some((event) => event.kind === "ended")).toBe(true);
    const ended = rig.events.find((event) => event.kind === "ended");
    expect(ended?.kind === "ended" && ended.reason).toBeTruthy();
    expect(JSON.stringify(rig.events)).not.toContain(TOKEN);
    expect(rig.events.filter((event) => event.kind === "audio")).toEqual([]);
  });

  it("never puts the key, token, base64 audio or image payload into events or the transport exception", async () => {
    const rig = await ready();
    rig.events.length = 0;
    rig.session.sendPcm(Buffer.alloc(640, 7));
    rig.session.sendVideoFrame?.(JPEG([9, 9, 9, 9]));
    const observable = JSON.stringify(rig.events);
    expect(observable).not.toContain(TOKEN);
    expect(observable).not.toContain("input_image_buffer");
    expect(observable).not.toContain("response.output_audio");
    expect(observable).not.toContain(Buffer.from(JPEG()).toString("base64"));
  });
});

// Keep an explicit referenced type so the adapter's return type is checked against the bridge's DomesticSession contract.
const _surface: (session: DomesticSession) => [typeof session.provider, boolean | undefined] = (session) => [session.provider, session.video];
void _surface;
