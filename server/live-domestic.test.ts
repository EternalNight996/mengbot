import { describe, expect, it, vi } from "vitest";
import {
  domesticAckFrame,
  domesticAddressProblem,
  domesticAudioFrame,
  domesticGreetingFrame,
  domesticHeaders,
  domesticInstructionsFrame,
  domesticVoiceFrame,
  domesticInterruptFrame,
  domesticMicFrame,
  domesticOpeningFrame,
  domesticUrl,
  mossAudioContext,
  openDomesticSession,
  probeDomesticSession,
  readDomesticEvent,
  type DomesticSocket,
  type DomesticSessionConfig,
} from "./live/live-domestic.ts";
import { domesticLiveGreeting, domesticLiveInstructions } from "./live/live-domestic-call.ts";
import { domesticLiveProvider } from "../shared/live-providers.ts";

/** A socket that records what was sent and lets a test play the vendor's side. */
class FakeSocket implements DomesticSocket {
  readyState = 0;
  readonly sent: Array<string | Buffer> = [];
  closed: { code?: number; reason?: string } | null = null;
  private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  send(data: string | Buffer) { this.sent.push(data); }
  close(code?: number, reason?: string) { this.readyState = 3; this.closed = { code, reason }; }
  on = ((event: string, listener: (...args: unknown[]) => void) => {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }) as DomesticSocket["on"];
  emit(event: string, ...args: unknown[]) {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
  open() { this.readyState = 1; this.emit("open"); }
  json(value: unknown) { this.emit("message", JSON.stringify(value), false); }
  pcm(bytes: number[]) { this.emit("message", Buffer.from(bytes), true); }
}

const MOSS: DomesticSessionConfig = { provider: "moss", key: "moss-key", voice: "moss-live-1.0" };
const DASHSCOPE: DomesticSessionConfig = { provider: "dashscope", key: "sk-dash", voice: "Cherry", instructions: "You are Pepper." };

describe("what the voice model is told", () => {
  it("makes it the mouth, not the brain: every request goes to the bot", () => {
    const text = domesticLiveInstructions({ name: "  Pepper\n", title: "Backend", description: "Line one\nline two" });
    expect(text.split("\n")[0]).toBe("You are the voice of Pepper, Backend, an agent that runs in MengBot on this computer. Line one line two");
    expect(text).toContain("For every request from the user, delegate it to the backend at once");
    expect(text).toContain("speak it in the first person, word for word");
    expect(text).toContain("cannot read files, run tools, look things up or answer from your own knowledge");
  });
});

describe("session addresses", () => {
  it("uses the vendor's published address and model until something else is saved", () => {
    expect(domesticUrl(MOSS)).toBe("wss://api.mosi.cn/v1/realtime?model=moss-live-1.0");
    expect(domesticUrl(DASHSCOPE)).toBe("wss://dashscope.aliyuncs.com/api-ws/v1/realtime?model=qwen3-omni-flash-realtime");
  });

  it("takes a saved address and model over the defaults, without duplicating the model query", () => {
    const saved = { ...MOSS, endpoint: "wss://vault.example/realtime?model=custom", model: "custom" };
    expect(domesticUrl(saved)).toBe("wss://vault.example/realtime?model=custom");
  });

  it("refuses a plain-http address, a keyless session and an empty model", () => {
    expect(domesticAddressProblem({ ...MOSS, endpoint: "http://api.mosi.cn/v1/realtime" })).toContain("wss://");
    expect(domesticAddressProblem({ ...MOSS, key: "  " })).toContain("key");
    // A published default fills a blank model; a provider without one must be told its model.
    expect(domesticAddressProblem({ provider: "minimax", key: "k", endpoint: "", model: " " })).toContain("model");
    expect(domesticAddressProblem({ ...MOSS, endpoint: "wss://user:pass@api.mosi.cn/v1/realtime" })).toContain("username");
    expect(domesticAddressProblem(MOSS)).toBeNull();
  });

  it("routes Volcengine to the native Seeduplex contract instead of legacy address fields", () => {
    const volcengine: DomesticSessionConfig = { provider: "volcengine", key: "  k-volc  ", endpoint: "wss://legacy.example/realtime", model: "legacy-model" };
    expect(domesticLiveProvider("volcengine")).toMatchObject({ protocol: "seeduplex", model: "1.2.6.1" });
    expect(domesticAddressProblem(volcengine)).toBeNull();
    // Saved legacy overrides neither redirect the key nor change the native model.
    expect(domesticUrl(volcengine)).toBe("wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue");
    expect(domesticHeaders(volcengine)).toEqual({ "X-Api-Key": "k-volc" });
    expect(JSON.parse(domesticOpeningFrame(volcengine))).toMatchObject({
      type: "session.create",
      session: {
        model: "1.2.6.1",
        audio: { input: { format: { type: "pcm", rate: 16000 } }, output: { format: { type: "pcm_s16le", rate: 24000 } } },
      },
    });
    expect(domesticAddressProblem({ ...volcengine, key: "  " })).toContain("key");
      // A saved legacy endpoint is ignored rather than rejected or dialed; native Seeduplex always pins its published address.
    expect(domesticAddressProblem({ ...volcengine, endpoint: "wss://elsewhere.example/realtime" })).toBeNull();
    expect(domesticUrl({ ...volcengine, endpoint: "wss://elsewhere.example/realtime" })).toBe("wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue");
    // The others still follow the address rules.
    expect(domesticAddressProblem({ ...MOSS, endpoint: "" })).toBeNull();
  });

  it("keeps a loopback test server usable and sends the key as a bearer token", () => {
    expect(domesticAddressProblem({ ...MOSS, endpoint: "ws://127.0.0.1:9000/realtime" })).toBeNull();
    expect(domesticHeaders(MOSS)).toEqual({ authorization: "Bearer moss-key" });
  });
});

describe("frames", () => {
  it("attaches a MOSS session, then asks for the microphone in the vendor's own frames", () => {
    // The model travels in the address's query string, so the attach frame names no model.
    expect(JSON.parse(domesticOpeningFrame(MOSS))).toEqual({ action: "attach_session", session_id: null });
    expect(JSON.parse(domesticMicFrame(true))).toEqual({ action: "mic_state", enabled: true });
    expect(JSON.parse(domesticInstructionsFrame("You are Pepper."))).toEqual({ action: "session.update", session: { instructions: "You are Pepper." } });
  });

  it("attaches the MengBot gateway relay with a MOSS attach_session, never an OpenAI session.update", () => {
    const GATEWAY: DomesticSessionConfig = { ...MOSS, provider: "mengbot", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0" };
    expect(domesticAddressProblem(GATEWAY)).toBeNull();
    expect(domesticUrl(GATEWAY)).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime?model=moss-vl-realtime-1.0");
    expect(JSON.parse(domesticOpeningFrame(GATEWAY))).toEqual({ action: "attach_session", session_id: null });
  });

  it("opens an OpenAI-compatible session with voice and instructions", () => {
    const frame = JSON.parse(domesticOpeningFrame(DASHSCOPE));
    expect(frame.type).toBe("session.update");
    expect(frame.session).toMatchObject({ modalities: ["audio", "text"], input_audio_format: "pcm16", output_audio_format: "pcm16", voice: "Cherry", instructions: "You are Pepper." });
  });

  it("sends audio as raw PCM to MOSS and as base64 events to an OpenAI-compatible vendor", () => {
    const pcm = Buffer.from([1, 2, 3, 4]);
    expect(domesticAudioFrame("moss", pcm)).toBe(pcm);
    expect(JSON.parse(domesticAudioFrame("openai-ws", pcm) as string)).toEqual({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
  });

  it("acknowledges played audio on MOSS only, and interrupts in each protocol's own words", () => {
    expect(JSON.parse(domesticAckFrame("moss", { runId: "r", turnId: "t", chunkId: "c" })!))
      .toEqual({ action: "playback.chunk.completed", run_id: "r", turn_id: "t", chunk_id: "c" });
    // A receipt without a chunk id ends the whole reply.
    expect(JSON.parse(domesticAckFrame("moss", { runId: "r", turnId: "t" })!)).toEqual({ action: "playback.completed", run_id: "r", turn_id: "t" });
    expect(domesticAckFrame("openai-ws", {})).toBeNull();
    expect(JSON.parse(domesticInterruptFrame("moss", { runId: "r", turnId: "t", playedMs: 150 })))
      .toEqual({ action: "playback.stopped", run_id: "r", turn_id: "t", played_audio_ms: 150 });
    expect(JSON.parse(domesticInterruptFrame("openai-ws"))).toEqual({ type: "response.cancel" });
  });
});

describe("reading vendor events", () => {
  it("reads a MOSS session attach, a configuration, an interruption and an error", () => {
    expect(readDomesticEvent("moss", JSON.stringify({ action: "session_attached", data: { session_id: "s1", memory_scope: "session", delegation: "none" } })))
      .toEqual({ kind: "ready", session: "s1" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "session.updated", data: { error: "", tools: [] } })))
      .toEqual({ kind: "ready", session: "" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "session.updated", data: { error: "session.instructions is too long" } })))
      .toEqual({ kind: "ended", reason: "session.instructions is too long" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "response.interrupted", data: { run_id: "r" } }))).toEqual({ kind: "interrupted" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "response.audio.stop", data: { run_id: "r", turn_id: "t" } }))).toEqual({ kind: "interrupted" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "error", data: { type: "error", error: { code: "invalid_public_request", message: "key is revoked" } } })))
      .toEqual({ kind: "ended", reason: "key is revoked" });
  });

  it("reads MOSS's both transcripts, and keeps the audio context out of the event stream", () => {
    expect(readDomesticEvent("moss", JSON.stringify({ action: "input.transcript.done", data: { text: "你好" } })))
      .toEqual({ kind: "transcript", role: "user", text: "你好" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "input.transcript.revised", data: { text: "你好呀", previous: "你好" } })))
      .toEqual({ kind: "transcript", role: "user", text: "你好呀" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "output.transcript.updated", data: { text: "在的" } })))
      .toEqual({ kind: "transcript", role: "assistant", text: "在的" });
    expect(readDomesticEvent("moss", JSON.stringify({ action: "response.audio.context", data: { run_id: "r", turn_id: "t", chunk_id: "c" } }))).toBeNull();
    expect(mossAudioContext(JSON.stringify({ action: "response.audio.context", data: { run_id: "r", turn_id: "t", chunk_id: "c" } })))
      .toEqual({ runId: "r", turnId: "t", chunkId: "c" });
    expect(mossAudioContext(JSON.stringify({ action: "session_attached", data: {} }))).toBeNull();
  });

  it("reads an OpenAI-compatible session, a reply chunk with its context, and a user transcript", () => {
    expect(readDomesticEvent("openai-ws", JSON.stringify({ type: "session.updated", session: { id: "s2" } }))).toEqual({ kind: "ready", session: "s2" });
    const audio = readDomesticEvent("openai-ws", JSON.stringify({ type: "response.audio.delta", delta: Buffer.from([9, 8]).toString("base64"), context: { run_id: "r1", turn_id: "t1", chunk_id: "c1" } }));
    expect(audio).toMatchObject({ kind: "audio", context: { runId: "r1", turnId: "t1", chunkId: "c1" } });
    expect((audio as { pcm: Buffer }).pcm.equals(Buffer.from([9, 8]))).toBe(true);
    expect(readDomesticEvent("openai-ws", JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "你好" }))).toEqual({ kind: "transcript", role: "user", text: "你好" });
  });

  it("ignores what it does not use instead of failing the call", () => {
    expect(readDomesticEvent("moss", "not json")).toBeNull();
    expect(readDomesticEvent("openai-ws", JSON.stringify({ type: "rate_limits.updated" }))).toBeNull();
  });
});

describe("a session", () => {
  it("attaches, waits for the session before the microphone, pairs audio with its context, and closes", async () => {
    const socket = new FakeSocket();
    const events: unknown[] = [];
    const opening = openDomesticSession(MOSS, (event) => events.push(event), { connect: () => socket });
    socket.open();
    const session = await opening;
    expect(session.provider.name).toBe("MOSS-Live");
    // Only the attach goes out first: the microphone waits for session_attached.
    expect(socket.sent.map((frame) => JSON.parse(String(frame)))).toEqual([{ action: "attach_session", session_id: null }]);

    // The vendor names each chunk's run, turn and chunk, then sends that chunk as a binary frame.
    socket.json({ action: "response.audio.context", data: { run_id: "r", turn_id: "t", chunk_id: "c" } });
    socket.json({ action: "session_attached", data: { session_id: "s", memory_scope: "session", delegation: "none" } });
    socket.pcm([1, 2]);
    expect(events).toEqual([
      { kind: "ready", session: "s" },
      { kind: "audio", pcm: Buffer.from([1, 2]), context: { runId: "r", turnId: "t", chunkId: "c" } },
    ]);
    expect(JSON.parse(String(socket.sent[1]))).toEqual({ action: "mic_state", enabled: true });

    session.sendPcm(Buffer.from([7]));
    // A receipt the page sends without the vendor's ids still names the chunk that just played.
    session.acknowledgePlayed({});
    session.completeReply({ runId: "r", turnId: "t" });
    session.interrupt(120);
    expect(socket.sent.slice(2).map((frame) => Buffer.isBuffer(frame) ? "pcm" : JSON.parse(String(frame)))).toEqual([
      "pcm",
      { action: "playback.chunk.completed", run_id: "r", turn_id: "t", chunk_id: "c" },
      { action: "playback.completed", run_id: "r", turn_id: "t" },
      { action: "playback.stopped", run_id: "r", turn_id: "t", played_audio_ms: 120 },
    ]);

    session.close();
    expect(socket.closed?.code).toBe(1000);
    socket.emit("close", 1006, Buffer.from("vendor gone"));
    // A call the app hung up does not also report that the vendor ended it.
    expect(events.filter((event) => (event as { kind: string }).kind === "ended")).toEqual([]);
  });

  it("asks MOSS to hand the bot's work to the app, and reads the delegations back", async () => {
    expect(JSON.parse(domesticOpeningFrame({ ...MOSS, delegation: true })))
      .toEqual({ action: "attach_session", session_id: null, delegation: { type: "client" } });
    const event = readDomesticEvent("moss", JSON.stringify({
      action: "session.delegation.created",
      data: {
        type: "session.delegation.created",
        objective: "查一下这个月的账单",
        purpose: "task",
        timeout_ms: 20_000,
        context: [{ role: "user", content: "帮我看看账单" }],
        delegation: { id: "d1", type: "delegation", target: "client" },
      },
    }));
    expect(event).toEqual({
      kind: "delegation",
      delegation: { id: "d1", objective: "查一下这个月的账单", purpose: "task", timeoutMs: 20_000, context: [{ role: "user", content: "帮我看看账单" }] },
    });
    // A delegation aimed elsewhere is not ours to run.
    expect(readDomesticEvent("moss", JSON.stringify({ action: "session.delegation.created", data: { delegation: { id: "d2", target: "server" } } }))).toBeNull();
  });

  it("speaks progress, thinking and a cancellation in the vendor's own frames", async () => {
    const socket = new FakeSocket();
    const opening = openDomesticSession({ ...MOSS, delegation: true }, () => {}, { connect: () => socket });
    socket.open();
    const session = await opening;
    session.commentary("查到了，两张账单。", "d1");
    session.thinking("账单接口返回 200", "d1");
    session.cancelDelegation("d1", "person hung up");
    expect(socket.sent.slice(1).map((frame) => JSON.parse(String(frame)))).toEqual([
      { action: "session.commentary.append", content: "查到了，两张账单。", status: "completed", delegation_id: "d1" },
      { action: "session.thinking.append", content: "账单接口返回 200", delegation_id: "d1" },
      { action: "session.delegation.cancel", delegation_id: "d1", reason: "person hung up" },
    ]);
  });

  it("switches the gateway call to a warm voice and speaks the named greeting before the microphone opens", async () => {
    const socket = new FakeSocket();
    const config: DomesticSessionConfig = {
      ...MOSS, provider: "mengbot", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0",
      voice: "", instructions: "You are Pepper.", greeting: "您好，我是小光，请问有什么可以帮到您？",
    };
    const opening = openDomesticSession(config, () => {}, { connect: () => socket });
    socket.open();
    await opening;
    socket.json({ action: "session_attached", data: { session_id: "s" } });
    expect(socket.sent.slice(1).map((frame) => JSON.parse(String(frame)))).toEqual([
      { action: "change_voice", voice_name: "6c3152b1-1d4f-4e49-ade3-09f447712fec" },
      { action: "session.update", session: { instructions: "You are Pepper." } },
      { action: "response.create", event_id: "mengbot-greeting", response: { speech: "您好，我是小光，请问有什么可以帮到您？", interrupt: false } },
      { action: "mic_state", enabled: true },
    ]);
    // A voice the person picked in settings is honoured; frame builders trim and bound what they send.
    expect(JSON.parse(domesticVoiceFrame(" 6cc93520-3207-4f7a-bca9-2d560b9c306b "))).toEqual({ action: "change_voice", voice_name: "6cc93520-3207-4f7a-bca9-2d560b9c306b" });
    expect(JSON.parse(domesticGreetingFrame(" 你好 "))).toEqual({ action: "response.create", event_id: "mengbot-greeting", response: { speech: "你好", interrupt: false } });
  });

  it("greets with the bot's own name, falling back to a plain assistant", () => {
    expect(domesticLiveGreeting({ name: "deepseek 小光" })).toBe("您好，我是deepseek 小光，请问有什么可以帮到您？");
    expect(domesticLiveGreeting(null)).toBe("您好，我是您的智能助手，请问有什么可以帮到您？");
  });

  it("lets a bot's own call role rename it, add its speaking style and write its opening line", () => {
    expect(domesticLiveGreeting({ name: "小光" }, { name: "小秘书", greeting: "你好，我是{name}，很高兴接到您的电话。" })).toBe("你好，我是小秘书，很高兴接到您的电话。");
    expect(domesticLiveGreeting({ name: "小光" }, { greeting: "您好，我是{name}，请问有什么可以帮到您？" })).toBe("您好，我是小光，请问有什么可以帮到您？");
    const instructions = domesticLiveInstructions({ name: "小光", title: "助理" }, { name: "小秘书", prompt: "说话温柔，称呼对方为您。" });
    expect(instructions).toContain("You are the voice of 小秘书, 助理");
    expect(instructions).toContain("说话温柔，称呼对方为您。");
    // Without a role the old behaviour is unchanged.
    expect(domesticLiveInstructions({ name: "小光" })).toContain("You are the voice of 小光,");
  });

  it("sends the bot's instructions before the microphone, on the vendor's session.update", async () => {
    const socket = new FakeSocket();
    const opening = openDomesticSession({ ...MOSS, instructions: "You are Pepper." }, () => {}, { connect: () => socket });
    socket.open();
    await opening;
    socket.json({ action: "session_attached", data: { session_id: "s" } });
    expect(socket.sent.slice(1).map((frame) => JSON.parse(String(frame)))).toEqual([
      { action: "session.update", session: { instructions: "You are Pepper." } },
      { action: "mic_state", enabled: true },
    ]);
  });

  it("says in the person's words when the vendor is unreachable", async () => {
    const socket = new FakeSocket();
    const opening = openDomesticSession(MOSS, () => {}, { connect: () => socket });
    socket.emit("error", new Error("ENOTFOUND"));
    await expect(opening).rejects.toThrow(/Could not reach the provider: ENOTFOUND/);
  });

  it("names a refused handshake as the key's problem, not the network's", async () => {
    const socket = new FakeSocket();
    const opening = openDomesticSession(MOSS, () => {}, { connect: () => socket });
    socket.emit("error", new Error("Unexpected server response: 403"));
    await expect(opening).rejects.toThrow(/MOSS-Live refused the connection \(HTTP 403\)\. Check the key/);
  });
});

describe("probing a provider", () => {
  it("reports the round trip once the session attaches", async () => {
    const socket = new FakeSocket();
    const probe = probeDomesticSession(MOSS, { connect: () => socket, timeoutMs: 2_000 });
    socket.open();
    socket.json({ action: "session_attached", data: { session_id: "s" } });
    const result = await probe;
    expect(result).toMatchObject({ ok: true, provider: "MOSS-Live" });
    expect(socket.closed?.code).toBe(1000);
  });

  it("reports the vendor's refusal, not a bare failure", async () => {
    const socket = new FakeSocket();
    const probe = probeDomesticSession(MOSS, { connect: () => socket, timeoutMs: 2_000 });
    socket.open();
    socket.json({ action: "error", data: { type: "error", error: { code: "invalid_public_request", message: "invalid api key" } } });
    expect(await probe).toEqual({ ok: false, reason: "invalid api key" });
  });

  it("refuses before dialling when the settings are incomplete", async () => {
    const connect = vi.fn();
    expect(await probeDomesticSession({ ...MOSS, key: "" }, { connect })).toEqual({ ok: false, reason: expect.stringContaining("key") });
    expect(connect).not.toHaveBeenCalled();
  });
});
