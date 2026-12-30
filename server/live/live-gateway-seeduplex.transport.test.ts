// The MengBot gateway relay forwarding 豆包 Seeduplex: same JSON-event state machine as the vendor-direct provider,
// but dialled at the gateway route the catalogue declared, authenticating with the MengBot gateway token as Bearer,
// and naming the gateway's wire model in session.create. Fake sockets only — no vendor, gateway or real key.
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { DomesticLiveCalls } from "./live-domestic-call.ts";
import {
  domesticAddressProblem, domesticEffectiveProvider, domesticHeaders, domesticModel, domesticOpeningFrame, domesticUrl,
  openDomesticSession, probeDomesticSession,
  type DomesticEvent, type DomesticGatewayTransport, type DomesticSession, type DomesticSessionConfig, type DomesticSocket,
} from "./live-domestic.ts";
import { domesticLiveProvider } from "../../shared/live-providers.ts";

const GATEWAY_DUPLEX_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex";
const GATEWAY_MOSS_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime";
const TOKEN = "mb-gateway-token-fixture";
const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
const MOSS_MODEL = "moss-vl-realtime-1.0";
const SEEDUPLEX_VOICE = "zh_female_xiaohe_jupiter_bigtts";
const MOSS_VOICE = "6c3152b1-1d4f-4e49-ade3-09f447712fec";
const GATEWAY_NAME = "MengBot 聚合 · Seeduplex";

const GATEWAY: DomesticGatewayTransport = { protocol: "seeduplex", endpoint: GATEWAY_DUPLEX_URL, wireModel: "1.2.6.1", name: GATEWAY_NAME };
const GATEWAY_CONFIG: DomesticSessionConfig = {
  provider: "mengbot", endpoint: GATEWAY_DUPLEX_URL, model: DUPLEX_MODEL, key: TOKEN, voice: SEEDUPLEX_VOICE,
  instructions: "  Answer briefly.  ", greeting: "  你好，网关测试。  ", gateway: GATEWAY,
};

/** An in-memory relay socket. No network, gateway, vendor service or real credential is involved. */
class FakeSocket extends EventEmitter {
  readyState = 0;
  readonly sent: Array<string | Buffer> = [];
  readonly closes: Array<{ code?: number; reason?: string }> = [];
  send(data: string | Buffer): void { this.sent.push(typeof data === "string" ? data : Buffer.from(data)); }
  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closes.push({ code, reason });
  }
  open(): void { this.readyState = 1; this.emit("open"); }
  down(event: unknown): void { this.emit("message", JSON.stringify(event), false); }
  frames(): Array<Record<string, unknown>> { return this.sent.map((item) => JSON.parse(String(item)) as Record<string, unknown>); }
}

const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

function begin(overrides: Partial<DomesticSessionConfig> = {}) {
  const events: DomesticEvent[] = [];
  const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
  let socket: FakeSocket | undefined;
  const config = { ...GATEWAY_CONFIG, ...overrides };
  const sessionPromise = openDomesticSession(config, (event) => events.push(event), {
    connect: (url, headers) => {
      handshakes.push({ url, headers: { ...headers } });
      socket = new FakeSocket();
      return socket as unknown as DomesticSocket;
    },
  });
  if (!socket) throw new Error("the gateway Seeduplex transport did not request a socket");
  return { socket, events, handshakes, sessionPromise };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("gateway Seeduplex relay: dial, auth and session.create", () => {
  it("dials only the declared gateway route with the gateway Bearer token — never X-Api-Key or the vendor host", async () => {
    const rig = begin();
    expect(rig.handshakes).toEqual([{ url: GATEWAY_DUPLEX_URL, headers: { authorization: `Bearer ${TOKEN}` } }]);
    expect(rig.handshakes[0]!.headers).not.toHaveProperty("X-Api-Key");
    expect(rig.handshakes[0]!.url).not.toContain("openspeech.bytedance.com");
    expect(rig.handshakes[0]!.url).not.toContain("?model=");
    // A caller-supplied endpoint cannot repoint a gateway Seeduplex session: the transport owns the route.
    const hijack = begin({ endpoint: "wss://evil.example/steal" });
    expect(hijack.handshakes[0]!.url).toBe(GATEWAY_DUPLEX_URL);
    expect(hijack.handshakes[0]!.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
  });

  it("sends the Seeduplex session.create JSON event with the gateway wire model and Seeduplex audio formats", async () => {
    const rig = begin();
    rig.socket.open();
    await flush();
    expect(rig.socket.sent).toHaveLength(1);
    const create = rig.socket.frames()[0]!;
    const { event_id: eventId, ...body } = create;
    expect(eventId).toEqual(expect.stringMatching(/^evt_/));
    expect(body).toEqual({
      type: "session.create",
      session: {
        model: "1.2.6.1",
        instructions: "Answer briefly.",
        audio: {
          input: { format: { type: "pcm", rate: 16000 } },
          output: { format: { type: "pcm_s16le", rate: 24000 }, voice: SEEDUPLEX_VOICE, speed: 0, loudness: 0 },
        },
      },
    });
    // Not MOSS frames and not OpenAI Realtime events.
    expect(create).not.toHaveProperty("action");
    expect(create.type).not.toBe("session.update");
    expect(JSON.stringify(create)).not.toContain("attach_session");
    expect(JSON.stringify(create)).not.toContain(MOSS_MODEL);
  });

  it("becomes ready only after session.created, then speaks the Seeduplex greeting and keeps MOSS/OpenAI frames out", async () => {
    const rig = begin();
    rig.socket.open();
    await flush();
    rig.socket.down({ type: "session.updated", session: { id: "s-gateway" } });
    await flush();
    expect(rig.events).toEqual([]);
    rig.socket.down({ type: "session.created", session: { id: "s-gateway" } });
    const session = await rig.sessionPromise;
    expect(rig.events).toEqual([{ kind: "ready", session: "s-gateway" }]);
    expect(session.provider.protocol).toBe("seeduplex");
    expect(session.provider.name).toBe(GATEWAY_NAME);
    // The page is told Seeduplex's 16k→24k audio rates, not the aggregate MOSS relay's 48 kHz downlink.
    expect(session.provider.inputRate).toBe(16_000);
    expect(session.provider.outputRate).toBe(24_000);
    expect(session.endpoint).toBe(GATEWAY_DUPLEX_URL);
    expect(session.model).toBe("1.2.6.1");
    expect(rig.socket.sent).toHaveLength(2);
    expect(rig.socket.frames()[1]).toMatchObject({ type: "speech_text_buffer.commit", text: "你好，网关测试。" });

    // Uplink microphone audio is a JSON input_audio_buffer.append event, never a binary frame or MOSS payload.
    session.sendPcm(Buffer.from([1, 0, 2, 0]));
    const append = rig.socket.frames().at(-1)!;
    expect(append).toEqual({ type: "input_audio_buffer.append", audio: Buffer.from([1, 0, 2, 0]).toString("base64") });
    expect(typeof rig.socket.sent.at(-1)).toBe("string");

    // Downlink audio deltas become PCM for the player; MOSS-style binary frames and OpenAI events are ignored.
    rig.socket.down({ type: "response.output_audio.delta", delta: Buffer.from([3, 0, 4, 0]).toString("base64") });
    rig.socket.emit("message", Buffer.from("moss-binary"), true);
    rig.socket.down({ type: "response.audio.delta", delta: "AAAA" });
    expect(rig.events.filter((event) => event.kind === "audio")).toEqual([{ kind: "audio", pcm: Buffer.from([3, 0, 4, 0]) }]);

    // Interrupt / mute / hang-up use Seeduplex events only.
    session.interrupt();
    session.setMuted?.(true);
    session.setMuted?.(false);
    session.close("bye");
    const tail = rig.socket.frames().slice(-4);
    expect(tail.map((frame) => frame.type)).toEqual(["response.cancel", "input_audio_mute.commit", "input_audio_unmute.commit", "session.close"]);
    expect(tail.every((frame) => !("action" in frame))).toBe(true);
    expect(rig.socket.closes).toEqual([]); // waits for the bounded session.closed acknowledgement
    rig.socket.down({ type: "session.closed" });
    expect(rig.socket.closes).toEqual([{ code: 1000, reason: "bye" }]);
  });

  it("refuses a relay that answers with a vendor error before session.created", async () => {
    const rig = begin();
    rig.socket.open();
    await flush();
    rig.socket.down({ type: "error", error: { message: "quota exhausted", code: "40200001" } });
    await expect(rig.sessionPromise).rejects.toThrow(/quota exhausted/);
    expect(rig.events).toEqual([]);
    expect(rig.socket.closes[0]).toMatchObject({ code: 1000 });
  });
});

describe("transport helpers keep native Seeduplex and the MOSS relay intact", () => {
  it("derives the effective gateway provider from the internal transport only", () => {
    const gateway = domesticEffectiveProvider(GATEWAY_CONFIG)!;
    expect(gateway).toMatchObject({ id: "mengbot", protocol: "seeduplex", name: GATEWAY_NAME, endpoint: GATEWAY_DUPLEX_URL, model: "1.2.6.1", inputRate: 16_000, outputRate: 24_000 });
    // A gateway transport cannot be attached to a vendor-direct provider.
    expect(domesticEffectiveProvider({ provider: "moss", key: "k", gateway: GATEWAY })).toBeUndefined();
    expect(domesticAddressProblem({ provider: "moss", key: "k", gateway: GATEWAY })).toBeTruthy();
  });

  it("leaves the vendor-direct Volcengine provider byte-for-byte on its published endpoint, X-Api-Key and model", () => {
    const native = domesticEffectiveProvider({ provider: "volcengine", key: "speech-key" });
    expect(native).toBe(domesticLiveProvider("volcengine"));
    expect(native).toMatchObject({ protocol: "seeduplex", endpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue", model: "1.2.6.1" });
    const config: DomesticSessionConfig = { provider: "volcengine", key: "speech-key", voice: SEEDUPLEX_VOICE };
    expect(domesticUrl(config)).toBe("wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue");
    expect(domesticHeaders(config)).toEqual({ "X-Api-Key": "speech-key" });
    expect(domesticModel(config)).toBe("1.2.6.1");
    expect(domesticOpeningFrame(config)).toContain('"model":"1.2.6.1"');
  });

  it("keeps the aggregate MOSS relay free of Seeduplex transport and frames", () => {
    const moss: DomesticSessionConfig = { provider: "mengbot", endpoint: GATEWAY_MOSS_URL, model: MOSS_MODEL, key: TOKEN, voice: MOSS_VOICE };
    expect(domesticEffectiveProvider(moss)).toBe(domesticLiveProvider("mengbot"));
    expect(domesticUrl(moss)).toBe(`${GATEWAY_MOSS_URL}?model=${MOSS_MODEL}`);
    expect(domesticHeaders(moss)).toEqual({ authorization: `Bearer ${TOKEN}` });
    const opening = JSON.parse(domesticOpeningFrame(moss)) as Record<string, unknown>;
    expect(opening).toMatchObject({ action: "attach_session", session_id: null });
    expect(opening).not.toHaveProperty("type");
    expect(JSON.stringify(opening)).not.toContain("session.create");
  });
});

describe("the settings Test button probes the gateway Seeduplex relay through the same transport", () => {
  it("returns ok only after session.created, without speaking the greeting", async () => {
    const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
    let socket: FakeSocket | undefined;
    const result = probeDomesticSession({ ...GATEWAY_CONFIG, greeting: "must not be spoken" }, {
      timeoutMs: 500,
      connect: (url, headers) => { handshakes.push({ url, headers: { ...headers } }); socket = new FakeSocket(); return socket as unknown as DomesticSocket; },
    });
    await flush();
    expect(handshakes).toEqual([{ url: GATEWAY_DUPLEX_URL, headers: { authorization: `Bearer ${TOKEN}` } }]);
    socket!.open();
    await flush();
    expect(socket!.frames().map((frame) => frame.type)).toEqual(["session.create"]);
    expect(JSON.stringify(socket!.frames()[0])).not.toContain("must not be spoken");
    socket!.down({ type: "session.created", session: { id: "probe" } });
    await expect(result).resolves.toMatchObject({ ok: true, provider: GATEWAY_NAME });
    expect(socket!.frames().map((frame) => frame.type)).toEqual(["session.create", "session.close"]);
  });
});

describe("the call bridge announces the rates of the transport it actually opened", () => {
  it("announces 16k→24k and the Seeduplex name for a gateway Seeduplex call, and 16k→48k for the MOSS relay", async () => {
    const readyFrameFor = async (config: DomesticSessionConfig): Promise<Record<string, unknown>> => {
      let sink: ((event: DomesticEvent) => void) | undefined;
      const calls = new DomesticLiveCalls({
        open: async (next, onEvent) => {
          sink = onEvent;
          const provider = domesticEffectiveProvider(next)!;
          const session: DomesticSession = {
            provider,
            endpoint: provider.endpoint,
            model: provider.model,
            sendPcm() {}, acknowledgePlayed() {}, completeReply() {}, interrupt() {}, commentary() {}, thinking() {}, cancelDelegation() {}, close() {},
          };
          return session;
        },
      });
      const server = createServer((_request, response) => { response.statusCode = 404; response.end(); });
      server.on("upgrade", (request, socket, head) => {
        calls.accept({ req: request, socket: socket as Socket, head }, config, { botId: "bot-test", threadId: "thread-test" });
      });
      await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
      const port = (server.address() as AddressInfo).port;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/live`);
      const frames: Array<Record<string, unknown>> = [];
      ws.on("message", (data, isBinary) => { if (!isBinary) frames.push(JSON.parse(String(data)) as Record<string, unknown>); });
      try {
        for (let i = 0; i < 400 && (!sink || ws.readyState !== WebSocket.OPEN); i++) await new Promise((resolve) => setTimeout(resolve, 5));
        if (!sink || ws.readyState !== WebSocket.OPEN) throw new Error("bridge did not open in time");
        sink({ kind: "ready", session: "s-test" });
        for (let i = 0; i < 400 && !frames.some((frame) => frame.kind === "ready"); i++) await new Promise((resolve) => setTimeout(resolve, 5));
        const ready = frames.find((frame) => frame.kind === "ready");
        if (!ready) throw new Error("bridge did not announce readiness");
        return ready;
      } finally {
        ws.close();
        calls.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    };

    await expect(readyFrameFor(GATEWAY_CONFIG)).resolves.toEqual({ kind: "ready", provider: GATEWAY_NAME, inputRate: 16_000, outputRate: 24_000 });
    await expect(readyFrameFor({ provider: "mengbot", endpoint: GATEWAY_MOSS_URL, model: MOSS_MODEL, key: TOKEN, voice: MOSS_VOICE }))
      .resolves.toEqual({ kind: "ready", provider: "MengBot 聚合实时语音", inputRate: 16_000, outputRate: 48_000 });
  });
});
