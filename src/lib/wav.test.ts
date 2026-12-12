import { describe, expect, it } from "vitest";
import { encodeWavMono } from "./wav";

const ascii = (bytes: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...bytes.slice(offset, offset + length));

describe("WAV 编码", () => {
  it("写标准 44 字节头，长度与采样率对得上", () => {
    const bytes = encodeWavMono(new Float32Array([0, 1, -1]), 16_000);
    expect(bytes.byteLength).toBe(44 + 6);
    const view = new DataView(bytes.buffer);
    expect(ascii(bytes, 0, 4)).toBe("RIFF");
    expect(ascii(bytes, 8, 4)).toBe("WAVE");
    expect(ascii(bytes, 12, 4)).toBe("fmt ");
    expect(ascii(bytes, 36, 4)).toBe("data");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // 单声道
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16); // 位深
    expect(view.getUint32(40, true)).toBe(6); // data 字节数
  });

  it("采样值削顶而不是回绕", () => {
    const bytes = encodeWavMono(new Float32Array([2, -2, 0.5]), 8_000);
    const view = new DataView(bytes.buffer);
    expect(view.getInt16(44, true)).toBe(32_767);
    expect(view.getInt16(46, true)).toBe(-32_768);
    expect(view.getInt16(48, true)).toBe(16_384); // 0.5 × 0x7fff ≈ 16384
  });
});
