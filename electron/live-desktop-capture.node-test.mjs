import assert from "node:assert/strict";
import test from "node:test";
import {
  DESKTOP_CAPTURE_INTERVAL_MS, DESKTOP_JPEG_BUDGET_BYTES, createDesktopFrameCapture, fitDesktopDimensions, selectActiveWindowSource, selectDesktopSource,
} from "./live-desktop-capture.mjs";

/** Fake nativeImage thumbnail: resizing makes a new image; toJPEG returns deterministic in-memory bytes with JPEG framing. */
class FakeImage {
  constructor(width, height, { factor = 0.1, alwaysOversize = false } = {}) {
    this.width = width; this.height = height; this.factor = factor; this.alwaysOversize = alwaysOversize;
  }
  getSize() { return { width: this.width, height: this.height }; }
  isEmpty() { return false; }
  resize({ width, height }) { return new FakeImage(width, height, { factor: this.factor, alwaysOversize: this.alwaysOversize }); }
  toJPEG(quality) {
    const size = this.alwaysOversize ? DESKTOP_JPEG_BUDGET_BYTES + quality : Math.round(this.width * this.height * (quality / 100) * this.factor);
    const bytes = Buffer.alloc(Math.max(4, size));
    bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; bytes[bytes.length - 2] = 0xff; bytes[bytes.length - 1] = 0xd9;
    return bytes;
  }
}

test("desktop frames fit the shared <=1280x720 box and pick the display under the cursor", () => {
  assert.deepEqual(fitDesktopDimensions(1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(fitDesktopDimensions(1280, 720), { width: 1280, height: 720 });
  assert.deepEqual(fitDesktopDimensions(3840, 2160), { width: 1280, height: 720 });
  assert.deepEqual(fitDesktopDimensions(1080, 1920), { width: 405, height: 720 });
  assert.deepEqual(fitDesktopDimensions(640, 480), { width: 640, height: 480 });
  assert.equal(fitDesktopDimensions(0, 100), null);
  const first = { display_id: "10", thumbnail: new FakeImage(1280, 720) };
  const second = { display_id: "11", thumbnail: new FakeImage(1280, 720) };
  const empty = { display_id: "12", thumbnail: { isEmpty: () => true } };
  assert.equal(selectDesktopSource([empty, first, second], "11"), second);
  assert.equal(selectDesktopSource([empty, first], "99"), first);
  assert.equal(selectDesktopSource([empty], "12"), null);
});

test("captures the screen under the cursor at <=1280x720, keeps q0.78 within 100 KiB and returns only in-memory JPEG bytes", async () => {
  const calls = [];
  const desktopCapturer = { async getSources(options) { calls.push(options); return [
    { display_id: "10", thumbnail: new FakeImage(1280, 720) },
    { display_id: "11", thumbnail: new FakeImage(1280, 720) },
  ]; } };
  const screen = { getCursorScreenPoint: () => ({ x: 2000, y: 300 }), getDisplayNearestPoint: () => ({ id: 11, size: { width: 1920, height: 1080 }, scaleFactor: 1 }) };
  let now = 1000;
  const capture = createDesktopFrameCapture({ desktopCapturer, screen, now: () => now });
  const frame = await capture.capture();
  assert.equal(frame.ok, true);
  assert.equal(frame.mime, "image/jpeg");
  assert.equal(frame.displayId, "11");
  assert.equal(frame.width, 1280);
  assert.equal(frame.height, 720);
  assert.equal(frame.quality, 0.78, "official q70-80 first choice fits the 100 KiB budget");
  assert.ok(Buffer.isBuffer(frame.image));
  assert.ok(frame.image.length <= DESKTOP_JPEG_BUDGET_BYTES);
  assert.equal(frame.image[0], 0xff); assert.equal(frame.image[1], 0xd8);
  assert.equal(frame.image.at(-2), 0xff); assert.equal(frame.image.at(-1), 0xd9);
  assert.deepEqual(Object.keys(frame).sort(), ["displayId", "height", "image", "mime", "ok", "quality", "width"]);
  assert.deepEqual(calls, [{ types: ["window", "screen"], thumbnailSize: { width: 1280, height: 720 }, fetchWindowIcons: false }]);
});

test("prefers the active foreground window over the full screen and excludes MengBot's own Float window", async () => {
  const float = { id: "window:float", name: "Float", thumbnail: new FakeImage(340, 120) };
  const chat = { id: "window:chat", name: "好友聊天", thumbnail: new FakeImage(1000, 900) };
  const screenSource = { id: "screen:1", display_id: "10", thumbnail: new FakeImage(1280, 720) };
  assert.equal(selectActiveWindowSource([float, chat, screenSource]), chat);
  assert.equal(selectActiveWindowSource([float]), null);
  const screen = { getPrimaryDisplay: () => ({ id: 10, size: { width: 1920, height: 1080 }, scaleFactor: 1 }) };
  let now = 1000;
  const windowCapture = createDesktopFrameCapture({
    desktopCapturer: { async getSources() { return [float, chat, screenSource]; } }, screen, now: () => now,
  });
  const fromWindow = await windowCapture.capture();
  assert.equal(fromWindow.ok, true);
  assert.equal(fromWindow.displayId, null);
  assert.equal(fromWindow.width, 800);
  assert.equal(fromWindow.height, 720, "the 1000x900 window keeps its aspect and fills the 720p box");
  assert.equal(fromWindow.quality, 0.78);
  now += DESKTOP_CAPTURE_INTERVAL_MS;
  const screenFallback = createDesktopFrameCapture({
    desktopCapturer: { async getSources() { return [float, screenSource]; } }, screen, now: () => now,
  });
  const fallback = await screenFallback.capture();
  assert.equal(fallback.displayId, "10");
  assert.equal(fallback.width, 1280);
  assert.equal(fallback.height, 720);
});

test("tight budgets shrink resolution after trying every quality; an impossible frame is skipped, never oversize", async () => {
  const screen = { getPrimaryDisplay: () => ({ id: 1, size: { width: 1920, height: 1080 }, scaleFactor: 1 }) };
  const underTightBudget = createDesktopFrameCapture({ desktopCapturer: { async getSources() { return [{ display_id: "1", thumbnail: new FakeImage(1280, 720) }]; } }, screen, budgetBytes: 30 * 1024 });
  const frame = await underTightBudget.capture();
  assert.equal(frame.ok, true);
  assert.ok(frame.width < 1280 && frame.height < 720);
  assert.equal(frame.width, 960); assert.equal(frame.height, 540);
  assert.equal(frame.quality, 0.54);
  assert.ok(frame.image.length <= 30 * 1024);
  const impossible = createDesktopFrameCapture({ desktopCapturer: { async getSources() { return [{ display_id: "1", thumbnail: new FakeImage(1280, 720, { alwaysOversize: true }) }]; } }, screen });
  const none = await impossible.capture();
  assert.equal(none.ok, false);
  assert.equal(none.code, "too-large");
  assert.equal("image" in none, false);
});

test("main throttles requests to one capture per 500 ms and never overlaps two captures", async () => {
  let released;
  let calls = 0;
  const gate = new Promise((resolve) => { released = resolve; });
  const desktopCapturer = { async getSources() { calls += 1; await gate; return [{ display_id: "1", thumbnail: new FakeImage(1280, 720) }]; } };
  const screen = { getPrimaryDisplay: () => ({ id: 1, size: { width: 1280, height: 720 }, scaleFactor: 1 }) };
  let now = 5000;
  const capture = createDesktopFrameCapture({ desktopCapturer, screen, now: () => now });
  const first = capture.capture();
  const overlapping = await capture.capture();
  assert.deepEqual(overlapping, { ok: true, skipped: true, code: "busy" });
  assert.equal(calls, 1);
  released();
  assert.equal((await first).ok, true);
  now += DESKTOP_CAPTURE_INTERVAL_MS - 1;
  assert.deepEqual(await capture.capture(), { ok: true, skipped: true, code: "rate-limited" });
  assert.equal(calls, 1);
  now += 1;
  assert.equal((await capture.capture()).ok, true);
  assert.equal(calls, 2);
});

test("missing sources and denied/failed screen capture return clear errors with no frame and the next tick may retry", async () => {
  const screen = { getPrimaryDisplay: () => ({ id: 1, size: { width: 1280, height: 720 }, scaleFactor: 1 }) };
  let now = 0;
  const empty = createDesktopFrameCapture({ desktopCapturer: { async getSources() { return []; } }, screen, now: () => now });
  const none = await empty.capture();
  assert.equal(none.ok, false); assert.equal(none.code, "unavailable"); assert.match(none.reason, /屏幕|桌面/); assert.equal("image" in none, false);
  let mode = "denied";
  const failing = createDesktopFrameCapture({ desktopCapturer: { async getSources() { if (mode === "denied") throw new Error("Screen capture permission denied"); if (mode === "error") throw new Error("display sleeping"); return [{ display_id: "1", thumbnail: new FakeImage(1280, 720) }]; } }, screen, now: () => now });
  const denied = await failing.capture();
  assert.equal(denied.ok, false); assert.equal(denied.code, "permission"); assert.match(denied.reason, /权限/);
  now += 500; mode = "error";
  const failed = await failing.capture();
  assert.equal(failed.ok, false); assert.equal(failed.code, "unavailable"); assert.match(failed.reason, /无法采集/);
  now += 500; mode = "ok";
  assert.equal((await failing.capture()).ok, true, "permission/error is a failed attempt, not a permanently stuck source");
});
