import { describe, expect, it } from "vitest";
import {
  DOUBAO_AV_AUDIO_CHUNK_BYTES, DOUBAO_AV_ENDPOINT, DOUBAO_AV_INPUT_RATE, DOUBAO_AV_JPEG_BUDGET_BYTES, DOUBAO_AV_MODEL, DOUBAO_AV_OUTPUT_RATE,
  DoubaoAvWireError, decodeDoubaoAvBase64, doubaoAvAudioAppend, doubaoAvImageAppend, doubaoAvMuteInput, doubaoAvResponseCancel,
  doubaoAvSessionClose, doubaoAvSessionCreate, encodeDoubaoAvBase64, isValidDoubaoAvJpeg, readDoubaoAvEvent, sanitizeDoubaoAvErrorText,
} from "./doubao-realtime-wire.ts";

function failure(run: () => unknown): DoubaoAvWireError {
  try { run(); } catch (error) {
    expect(error).toBeInstanceOf(DoubaoAvWireError);
    return error as DoubaoAvWireError;
  }
  throw new Error("expected DoubaoAvWireError");
}
const object = (text: string): Record<string, unknown> => JSON.parse(text) as Record<string, unknown>;
const jpeg = (...body: number[]): Uint8Array => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, ...body, 0xff, 0xd9]);

describe("Doubao Realtime AV wire contract", () => {
  it("pins the AV endpoint/model/rates and stays independent of browser or Node globals", () => {
    expect(DOUBAO_AV_ENDPOINT).toBe("wss://openspeech.bytedance.com/api/v3/realtime");
    expect(DOUBAO_AV_MODEL).toBe("1.3.0.0");
    expect([DOUBAO_AV_INPUT_RATE, DOUBAO_AV_OUTPUT_RATE, DOUBAO_AV_AUDIO_CHUNK_BYTES]).toEqual([16000, 24000, 640]);
  });

  it("builds a compact audio-only session.create without session id, tools or video", () => {
    const raw = doubaoAvSessionCreate({ voice: "  test_voice-1  " }, "evt-1");
    expect(raw).toBe(JSON.stringify({ type: "session.create", event_id: "evt-1", session: { model: DOUBAO_AV_MODEL,
      audio: { input: { format: { type: "pcm", rate: 16000 } }, output: { format: { type: "pcm_s16le", rate: 24000 }, voice: "test_voice-1", speed: 0, loudness: 0 } } } }));
    const parsed = object(raw); const session = parsed.session as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(["type", "event_id", "session"]);
    expect(Object.keys(session)).toEqual(["model", "audio"]);
    expect(session).not.toHaveProperty("video"); expect(session).not.toHaveProperty("id"); expect(session).not.toHaveProperty("tools");
  });

  it("adds the gated JPEG candidate only for explicit video:true", () => {
    for (const video of [undefined, false]) {
      const session = object(doubaoAvSessionCreate({ voice: "test_voice", ...(video === undefined ? {} : { video }) }, "evt-1")).session as Record<string, unknown>;
      expect(session.video).toBeUndefined();
    }
    const session = object(doubaoAvSessionCreate({ voice: "test_voice", video: true }, "evt-1")).session as Record<string, unknown>;
    expect(session.video).toEqual({ frame_format: "JPEG", frame_rate: "2" });
    // Camera capability lives in session.video, never in session.extension or a top-level extension.
    expect(session).not.toHaveProperty("extension");
    expect(object(doubaoAvSessionCreate({ voice: "test_voice", video: true }, "evt-1"))).not.toHaveProperty("extension");
  });

  it("defaults session.model to 1.3.0.0 and accepts only a well-formed declared wire model from a relay", () => {
    expect((object(doubaoAvSessionCreate({ voice: "test_voice" }, "evt-1")).session as Record<string, unknown>).model).toBe("1.3.0.0");
    expect((object(doubaoAvSessionCreate({ voice: "test_voice", model: "  1.3.0.0  ", video: true }, "evt-1")).session as Record<string, unknown>).model).toBe("1.3.0.0");
    const relayed = object(doubaoAvSessionCreate({ voice: "test_voice", model: "1.3.0.9", video: true }, "evt-1")).session as Record<string, unknown>;
    expect(relayed.model).toBe("1.3.0.9");
    expect(relayed.video).toEqual({ frame_format: "JPEG", frame_rate: "2" });
    for (const model of ["", "   ", "has space", "1.3.0.0?key=x", "a".repeat(65), 13 as unknown as string]) {
      expect(failure(() => doubaoAvSessionCreate({ voice: "test_voice", model }, "evt-1")).code, String(model)).toBe("invalid_model");
    }
  });

  it("normalises instructions, trims by Unicode code point and omits blank prompts", () => {
    const text = "  first\r\nsecond\u0000\tthird  ";
    const withText = object(doubaoAvSessionCreate({ voice: "test_voice", instructions: text }, "evt-1")).session as Record<string, unknown>;
    expect(withText.instructions).toBe("first\nsecond \tthird");
    for (const instructions of [undefined, "", " \r\n "]) {
      const session = object(doubaoAvSessionCreate({ voice: "test_voice", ...(instructions === undefined ? {} : { instructions }) }, "evt-1")).session as Record<string, unknown>;
      expect(session).not.toHaveProperty("instructions");
    }
    const long = object(doubaoAvSessionCreate({ voice: "test_voice", instructions: "😀".repeat(8001) }, "evt-1")).session as Record<string, unknown>;
    expect(Array.from(long.instructions as string)).toHaveLength(8000);
    expect(Array.from(long.instructions as string).every((ch) => ch === "😀")).toBe(true);
  });

  it("rejects bad voice, instructions, options and event ids without echoing inputs", () => {
    expect(failure(() => doubaoAvSessionCreate({ voice: " " }, "evt-1")).code).toBe("invalid_voice");
    expect(failure(() => doubaoAvSessionCreate({ voice: "bad voice" }, "evt-1")).code).toBe("invalid_voice");
    expect(failure(() => doubaoAvSessionCreate({ voice: "a".repeat(129) }, "evt-1")).code).toBe("invalid_voice");
    expect(failure(() => doubaoAvSessionCreate({ voice: "test_voice", instructions: 42 as unknown as string }, "evt-1")).code).toBe("invalid_instructions");
    expect(failure(() => doubaoAvSessionCreate({ voice: "test_voice", video: "yes" as unknown as boolean }, "evt-1")).code).toBe("invalid_options");
    expect(failure(() => doubaoAvSessionCreate(null as unknown as { voice: string }, "evt-1")).code).toBe("invalid_options");
    const secretVoice = "invalid/voice/secret-marker";
    const error = failure(() => doubaoAvSessionCreate({ voice: secretVoice }, "evt-1"));
    expect(error.code).toBe("invalid_voice"); expect(String(error.message)).not.toContain(secretVoice);
    for (const id of ["", "has space", "x".repeat(129), "é"]) expect(failure(() => doubaoAvSessionCreate({ voice: "test_voice" }, id)).code).toBe("invalid_event_id");
    expect(object(doubaoAvSessionCreate({ voice: "test_voice" }, "e".repeat(128))).event_id).toBe("e".repeat(128));
  });

  it("encodes canonical RFC4648 Base64 with and without padding", () => {
    expect(encodeDoubaoAvBase64(new Uint8Array())).toBe("");
    expect(encodeDoubaoAvBase64(Uint8Array.of(102))).toBe("Zg==");
    expect(encodeDoubaoAvBase64(Uint8Array.of(102, 111))).toBe("Zm8=");
    expect(encodeDoubaoAvBase64(Uint8Array.of(102, 111, 111))).toBe("Zm9v");
    expect(encodeDoubaoAvBase64(Uint8Array.of(0, 255, 1))).toBe("AP8B");
    expect(failure(() => encodeDoubaoAvBase64("Zm9v" as unknown as Uint8Array)).code).toBe("invalid_options");
  });

  it("decodes only canonical padded Base64 within budget", () => {
    expect(Array.from(decodeDoubaoAvBase64("AP8B") ?? [])).toEqual([0, 255, 1]);
    expect(Array.from(decodeDoubaoAvBase64("AA==") ?? [])).toEqual([0]);
    for (const value of ["", "A", "AAA", "AA=", "AA===", " AP8B", "AP8B\n", "AP8B=", "AAAA====", "AP-B", "Zh==", "Zm9=", "Zg=", "Zg===）", "data:audio/pcm;base64,AP8B", "AA==AA==", 12, null, undefined]) {
      expect(decodeDoubaoAvBase64(value), String(value)).toBeNull();
    }
    expect(decodeDoubaoAvBase64("Zm9v", 2)).toBeNull();
    expect(Array.from(decodeDoubaoAvBase64("Zm9v", 3) ?? [])).toEqual([102, 111, 111]);
  });

  it("builds one 20 ms PCM append view without mutating caller bytes", () => {
    const pcm = new Uint8Array(640); pcm[639] = 0xff;
    const frame = object(doubaoAvAudioAppend(pcm, "evt-audio"));
    expect(Object.keys(frame)).toEqual(["type", "event_id", "audio"]);
    expect(frame.type).toBe("input_audio_buffer.append"); expect(frame.event_id).toBe("evt-audio");
    expect(Array.from(decodeDoubaoAvBase64(frame.audio) ?? [])).toEqual(Array.from(pcm));
    for (const bad of [new Uint8Array(), new Uint8Array(1), new Uint8Array(642), Uint8Array.from([0xff, 0xfe, 0x01]), "AA=="]) {
      expect(failure(() => doubaoAvAudioAppend(bad as Uint8Array, "evt-audio")).code).toBe("invalid_audio");
    }
  });

  it("validates only the JPEG boundary and enforces the decoded-byte budget", () => {
    const tiny = jpeg(); expect(isValidDoubaoAvJpeg(tiny)).toBe(true);
    for (const bad of [new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), jpeg().slice(0, -1), new Uint8Array(), "fff8ffd9", null]) expect(isValidDoubaoAvJpeg(bad)).toBe(false);
    expect(isValidDoubaoAvJpeg(jpeg(0), 9)).toBe(true); expect(isValidDoubaoAvJpeg(jpeg(0), 8)).toBe(false);
    expect(failure(() => doubaoAvImageAppend(jpeg(), "frame_1", "evt-v", 7)).code).toBe("invalid_options");
  });

  it("builds an image append with explicit frame correlation and classified errors", () => {
    const bytes = jpeg(1, 2, 3); const frame = object(doubaoAvImageAppend(bytes, "frame_7", "evt-v"));
    expect(Object.keys(frame)).toEqual(["type", "event_id", "frame_id", "image"]);
    expect(frame.type).toBe("input_image_buffer.append"); expect(frame.frame_id).toBe("frame_7"); expect(frame.event_id).toBe("evt-v");
    expect(Array.from(decodeDoubaoAvBase64(frame.image) ?? [])).toEqual(Array.from(bytes));
    expect(failure(() => doubaoAvImageAppend(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]), "frame_1", "evt-v")).code).toBe("invalid_image");
    expect(failure(() => doubaoAvImageAppend(doubaoAvImageAppend as unknown as Uint8Array, "frame_1", "evt-v")).code).toBe("invalid_image");
    expect(failure(() => doubaoAvImageAppend(jpeg(), "bad frame", "evt-v")).code).toBe("invalid_frame_id");
    expect(failure(() => doubaoAvImageAppend(jpeg(), "f".repeat(65), "evt-v")).code).toBe("invalid_frame_id");
    expect(failure(() => doubaoAvImageAppend(jpeg(), "frame_1", "bad event")).code).toBe("invalid_event_id");
    expect(DOUBAO_AV_JPEG_BUDGET_BYTES).toBe(384 * 1024);
    const max = new Uint8Array(DOUBAO_AV_JPEG_BUDGET_BYTES); max.set([0xff, 0xd8, 0xff], 0); max.set([0xff, 0xd9], max.length - 2);
    const over = new Uint8Array(DOUBAO_AV_JPEG_BUDGET_BYTES + 1); over.set([0xff, 0xd8, 0xff], 0); over.set([0xff, 0xd9], over.length - 2);
    expect(failure(() => doubaoAvImageAppend(over, "frame_max", "evt-v")).code).toBe("image_too_large");
    expect(object(doubaoAvImageAppend(max, "frame_max", "evt-v", DOUBAO_AV_JPEG_BUDGET_BYTES)).type).toBe("input_image_buffer.append");
  });

  it("pins control command shapes exactly", () => {
    expect(doubaoAvResponseCancel()).toBe("{\"type\":\"response.cancel\"}");
    expect(doubaoAvMuteInput(true, "evt-m")).toBe("{\"type\":\"input_audio_mute.commit\",\"event_id\":\"evt-m\"}");
    expect(doubaoAvMuteInput(false, "evt-u")).toBe("{\"type\":\"input_audio_unmute.commit\",\"event_id\":\"evt-u\"}");
    expect(doubaoAvSessionClose("evt-c")).toBe("{\"type\":\"session.close\",\"event_id\":\"evt-c\"}");
    expect(failure(() => doubaoAvSessionClose("bad close")).code).toBe("invalid_event_id");
    expect(failure(() => doubaoAvMuteInput(true, "")).code).toBe("invalid_event_id");
  });

  it("recognises readiness from a non-empty top-level or legacy nested session.created id", () => {
    expect(readDoubaoAvEvent(JSON.stringify({ type: "session.created", event_id: "evt_1", session: { id: "  sess_top  " } }))).toEqual({ kind: "ready", sessionId: "sess_top" });
    expect(readDoubaoAvEvent("{\"type\":\"session.created\",\"event\":{\"session\":{\"id\":\"  sess_1  \"}}}")).toEqual({ kind: "ready", sessionId: "sess_1" });
    for (const session of [{}, { id: "" }, { id: "   " }, { id: 12 }, { id: "x".repeat(257) }, null]) {
      expect(readDoubaoAvEvent(JSON.stringify({ type: "session.created", session, id: "top-level-must-not-be-used" }))).toEqual({ kind: "invalid", type: "session.created", reason: "missing_session_id" });
    }
    expect(readDoubaoAvEvent("{\"type\":\"session.created\"}")).toEqual({ kind: "invalid", type: "session.created", reason: "missing_session_id" });
    expect(readDoubaoAvEvent("{\"type\":\"session.updated\"}")).toEqual({ kind: "session-updated" });
    expect(readDoubaoAvEvent("{\"type\":\"session.closed\"}")).toEqual({ kind: "closed" });
  });

  it("maps lifecycle events without conflating audio completion with response completion", () => {
    const cases: Array<[string, string]> = [["response.created", "response-created"], ["response.canceled", "response-canceled"], ["response.done", "response-done"], ["response.output_audio.started", "output-audio-started"], ["response.output_audio.done", "output-audio-done"]];
    for (const [wire, kind] of cases) expect(readDoubaoAvEvent(JSON.stringify({ type: wire, response_id: "resp-1" }))).toEqual({ kind, responseId: "resp-1" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.done", response: { id: 42 } }))).toEqual({ kind: "response-done", responseId: "42" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.done", response_id: "bad id" }))).toEqual({ kind: "response-done" });
  });

  it("accepts canonical even-length PCM from delta or audio fallback only", () => {
    for (const field of ["delta", "audio"]) {
      const event = readDoubaoAvEvent(JSON.stringify({ type: "response.output_audio.delta", [field]: "AP8=", response_id: "r1" }));
      expect(event?.kind).toBe("audio"); if (event?.kind === "audio") { expect(Array.from(event.pcm)).toEqual([0, 255]); expect(event.responseId).toBe("r1"); }
    }
    for (const bad of [{ delta: "AA==" }, { delta: "Zh==" }, { delta: "" }, { delta: 7 }, { audio: "!!" }, {}]) {
      const event = readDoubaoAvEvent(JSON.stringify({ type: "response.output_audio.delta", ...bad }));
      expect(event).toEqual({ kind: "invalid", type: "response.output_audio.delta", reason: "invalid_audio_delta" });
      expect(event && "pcm" in event).toBe(false);
    }
  });

  it("maps ASR and assistant text as captions, keeping finals distinct", () => {
    expect(readDoubaoAvEvent("{\"type\":\"conversation.item.input_audio_transcription.started\"}")).toEqual({ kind: "transcript-start", role: "user" });
    expect(readDoubaoAvEvent("{\"type\":\"conversation.item.input_audio_transcription.delta\",\"delta\":\"hello\"}")).toEqual({ kind: "transcript", role: "user", text: "hello", final: false });
    expect(readDoubaoAvEvent("{\"type\":\"conversation.item.input_audio_transcription.completed\",\"transcript\":\"done\"}")).toEqual({ kind: "transcript", role: "user", text: "done", final: true });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.output_text.delta", delta: "ans", response_id: "r2" }))).toEqual({ kind: "transcript", role: "assistant", text: "ans", final: false, responseId: "r2" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.output_text.done", text: "answer", response_id: "r2" }))).toEqual({ kind: "transcript", role: "assistant", text: "answer", final: true, responseId: "r2" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.output_text.delta", delta: 9 }))).toEqual({ kind: "ignored", type: "response.output_text.delta" });
    const huge = readDoubaoAvEvent(JSON.stringify({ type: "response.output_text.delta", delta: "字".repeat(20000) }));
    expect(huge?.kind === "transcript" && Array.from(huge.text)).toHaveLength(16384);
  });

  it("returns null only for non-JSON/untyped input and ignores unknown typed events", () => {
    for (const raw of ["", "not-json", "null", "[]", "42", "{}", JSON.stringify({ type: 7 }), JSON.stringify({ type: "" }), null, 3, {}]) expect(readDoubaoAvEvent(raw)).toBeNull();
    expect(readDoubaoAvEvent(JSON.stringify({ type: "response.function_call_arguments.delta", delta: "x" }))).toEqual({ kind: "ignored", type: "response.function_call_arguments.delta" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "bad type", raw: "must-not-leak" }))).toEqual({ kind: "ignored", type: "unknown" });
    expect(readDoubaoAvEvent(JSON.stringify({ type: "conversation.item.created", item: { secret: "must-not-leak" } }))).toEqual({ kind: "ignored", type: "conversation.item.created" });
  });

  it("sanitises upstream errors including vendor-prefixed fake tokens, URLs and headers", () => {
    const fake = "sk-not-a-real-key-12345";
    const message = `Authorization: Bearer ${fake} failed at https://example.invalid/path?token=${fake} with key=${fake}`;
    const event = readDoubaoAvEvent(JSON.stringify({ type: "error", error: { message, code: "upstream_bad", phase: "create" }, raw: { payload: "must-not-leak" } }));
    expect(event?.kind).toBe("error"); if (event?.kind === "error") {
      expect(event.message).not.toContain(fake); expect(event.message).not.toContain("example.invalid"); expect(event.message).not.toContain("Bearer");
      expect(event.message).toContain("[已隐藏]"); expect(event.code).toBe("upstream_bad"); expect(event.phase).toBe("create");
    }
    const serialised = JSON.stringify(event); for (const forbidden of [fake, "must-not-leak", "payload"]) expect(serialised).not.toContain(forbidden);
    expect(sanitizeDoubaoAvErrorText("x-api-key: abc\nsecret = s3\u0000token: t4")).not.toMatch(/abc|s3|t4/);
    expect(sanitizeDoubaoAvErrorText(" ")).toBeUndefined(); expect(sanitizeDoubaoAvErrorText(5)).toBeUndefined();
    expect(sanitizeDoubaoAvErrorText("x".repeat(500))).toHaveLength(300);
    expect(readDoubaoAvEvent(JSON.stringify({ type: "error", error: { message: "bad " + fake }, code: "bad code" }))).toEqual({ kind: "error", message: "bad [已隐藏]" });
    expect(readDoubaoAvEvent("{\"type\":\"error\"}")).toEqual({ kind: "error", message: "豆包 Realtime AV 返回了错误。" });
  });
});
