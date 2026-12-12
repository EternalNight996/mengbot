import { describe, expect, it, vi } from "vitest";
import { domesticBridgeUrl, toFloat32, toPcm16 } from "./live-domestic-call";

describe("PCM for a China-hosted call", () => {
  it("turns float samples into signed 16-bit bytes and back", () => {
    const pcm = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]));
    expect(Array.from(pcm)).toEqual([0, Math.round(0.5 * 0x7fff), Math.round(-0.5 * 0x8000), 0x7fff, -0x8000]);
    const back = toFloat32(pcm);
    expect(back.length).toBe(5);
    expect(back[0]).toBe(0);
    expect(back[1]).toBeCloseTo(0.5, 3);
  });

  it("clamps rather than wrapping a loud sample", () => {
    expect(Array.from(toPcm16(new Float32Array([2, -2])))).toEqual([0x7fff, -0x8000]);
  });

  it("keeps an empty buffer empty", () => {
    expect(toPcm16(new Float32Array(0)).length).toBe(0);
    expect(toFloat32(new Int16Array(0)).length).toBe(0);
  });
});

describe("the bridge address", () => {
  it("points at the same origin's audio channel with the bot and chat", () => {
    const url = new URL(domesticBridgeUrl({ botId: "bot1", threadId: "t1" }, "/api/live/domestic"));
    expect(url.pathname).toBe("/api/live/domestic");
    expect(url.searchParams.get("botId")).toBe("bot1");
    expect(url.searchParams.get("threadId")).toBe("t1");
    expect(url.protocol).toBe("ws:");
  });
});

describe("starting the audio of a China-hosted call", () => {
  function fakeContext(state: AudioContextState, resume: () => Promise<void>) {
    const node = { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null as null | (() => void) };
    return {
      state,
      currentTime: 0,
      sampleRate: 16_000,
      destination: {},
      resume,
      close: async () => {},
      createBuffer: () => ({ copyToChannel() {}, duration: 0 }),
      createBufferSource: () => node,
      createGain: () => ({ connect() {}, gain: { value: 0 } }),
      createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
      createScriptProcessor: () => ({ connect() {}, disconnect() {}, onaudioprocess: null }),
    } as unknown as AudioContext;
  }

  class FakeSocket {
    static readonly OPEN = 1;
    readyState = 0;
    binaryType = "arraybuffer";
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    readonly sent: unknown[] = [];
    send(data: unknown) { this.sent.push(data); }
    close() { this.readyState = 3; }
    deliver(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }

  it("resumes the suspended player when the provider is ready", async () => {
    const { openDomesticAudio } = await import("./live-domestic-call");
    const resume = vi.fn(async () => {});
    const socket = new FakeSocket();
    const audio = await openDomesticAudio(
      { botId: "bot1", threadId: "t1" },
      { onReady() {}, onCaption() {}, onInterrupted() {}, onEnded() {} },
      {
        socket: () => socket as unknown as WebSocket,
        audioContext: () => fakeContext("suspended", resume),
        getUserMedia: async () => ({ getTracks: () => [] }) as unknown as MediaStream,
      },
    );
    socket.readyState = FakeSocket.OPEN;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 48_000 });
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).toHaveBeenCalled();
    audio.hangUp();
  });
});
