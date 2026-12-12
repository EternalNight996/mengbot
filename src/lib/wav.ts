// 录音转 WAV：浏览器的 MediaRecorder 给出 WebM/Ogg，DeepSeek 的语音识别只收 16 位 PCM WAV 或 Ogg Opus。
// 这里在页面里解码（AudioContext）再编码成单声道 16 位 WAV，服务端不必装 ffmpeg。
// 纯函数部分可测；解码依赖浏览器，测试环境拿不到不做事。

/** 单声道 16 位 PCM WAV。`samples` 取值 [-1, 1]，超出会削顶而不是回绕。 */
export function encodeWavMono(samples: Float32Array, sampleRate: number): Uint8Array {
  const frames = samples.length;
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + frames * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // fmt 块大小
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // 单声道
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // 每秒字节数
  view.setUint16(32, 2, true); // 块对齐
  view.setUint16(34, 16, true); // 位深
  ascii(36, "data");
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
  }
  return bytes;
}

/** 浏览器里把任意可解码的录音转成 16 kHz 单声道 WAV；环境不支持或解码失败返回 null（调用方原样上传）。 */
export async function wavBlobFromAudio(audio: Blob): Promise<Blob | null> {
  if (typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") return null;
  const decoded = await (async () => {
    const context = new AudioContext();
    try {
      return await context.decodeAudioData(await audio.arrayBuffer());
    } finally {
      await context.close().catch(() => undefined);
    }
  })().catch(() => null);
  if (!decoded) return null;
  const targetRate = 16_000;
  const frames = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, frames, targetRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering().catch(() => null);
  if (!rendered) return null;
  const bytes = encodeWavMono(rendered.getChannelData(0), targetRate);
  // 复制进一个新建的 ArrayBuffer：Blob 的 BlobPart 不接受可能来自 SharedArrayBuffer 的视图。
  const owned = new Uint8Array(bytes.byteLength);
  owned.set(bytes);
  return new Blob([owned], { type: "audio/wav" });
}
