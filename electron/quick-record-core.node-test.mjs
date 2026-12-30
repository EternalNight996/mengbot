// Pure-unit coverage for the built-in region recorder: crop/DPI mapping, file naming, elapsed formatting, bar placement
// and the recording state machine (including pause time exclusion and terminal states).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const core = require("./quick-record-core.cjs");

test("formatElapsed renders mm:ss below an hour and hh:mm:ss from one hour", () => {
  assert.equal(core.formatElapsed(0), "00:00");
  assert.equal(core.formatElapsed(-50), "00:00");
  assert.equal(core.formatElapsed(999), "00:00");
  assert.equal(core.formatElapsed(1000), "00:01");
  assert.equal(core.formatElapsed(59_999), "00:59");
  assert.equal(core.formatElapsed(60_000), "01:00");
  assert.equal(core.formatElapsed(3_599_999), "59:59");
  assert.equal(core.formatElapsed(3_600_000), "01:00:00");
  assert.equal(core.formatElapsed(3_661_000), "01:01:01");
  assert.equal(core.formatElapsed(30 * 60 * 1000), "30:00");
  assert.equal(core.formatElapsed(NaN), "00:00");
});

test("recordFileName is MengBot-录屏-YYYYMMDD-HHMMSS.webm in local time", () => {
  const local = new Date(2026, 11, 27, 3, 4, 5);
  assert.equal(core.recordFileName(local), "MengBot-录屏-20261227-030405.webm");
  assert.equal(core.recordFileName(new Date(2027, 0, 2, 23, 59, 59)), "MengBot-录屏-20270102-235959.webm");
  assert.equal(core.recordFileName(local, "mp4"), "MengBot-录屏-20261227-030405.mp4");
  assert.throws(() => core.recordFileName(local, "../exe"), RangeError);
  assert.throws(() => core.recordFileName(new Date(NaN)), RangeError);
});

test("preferredRecordingMime asks for Opus when audio exists and plain VP9/VP8 for video-only, falling back honestly", () => {
  const all = () => true;
  assert.equal(core.preferredRecordingMime(true, all), "video/webm;codecs=vp9,opus");
  assert.equal(core.preferredRecordingMime(false, all), "video/webm;codecs=vp9");
  // A build that only knows video codec strings still records video-only for an audio attempt only if nothing else exists.
  const noOpus = (candidate) => !candidate.includes("opus");
  assert.equal(core.preferredRecordingMime(true, noOpus), "video/webm;codecs=vp9");
  assert.equal(core.preferredRecordingMime(false, (candidate) => candidate === "video/webm"), "video/webm");
  assert.equal(core.preferredRecordingMime(true, () => false), "");
});

test("selectionFractions normalizes frozen-capture pixels and clamps to the display", () => {
  const f = core.selectionFractions({ x: 480, y: 270, w: 960, h: 540 }, 1920, 1080);
  assert.deepEqual(f, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  // Dragged right-to-left / bottom-to-top still yields the same normalized positive region.
  assert.deepEqual(core.selectionFractions({ x: 1440, y: 810, w: -960, h: -540 }, 1920, 1080), f);
  // Overhang is clipped to the capture instead of producing an out-of-bounds crop.
  const clipped = core.selectionFractions({ x: 1820, y: 1020, w: 300, h: 200 }, 1920, 1080);
  assert.ok(clipped.x >= 0 && clipped.y >= 0 && clipped.x + clipped.w <= 1 && clipped.y + clipped.h <= 1);
  assert.equal(clipped.w > 0 && clipped.h > 0, true);
  assert.equal(core.selectionFractions({ x: 0, y: 0, w: 0, h: 10 }, 1920, 1080), null);
  assert.equal(core.selectionFractions({ x: 5000, y: 5000, w: 10, h: 10 }, 1920, 1080), null);
  assert.equal(core.selectionFractions({ x: 0, y: 0, w: 10, h: 10 }, 0, 1080), null);
  assert.equal(core.selectionFractions(null, 1920, 1080), null);
});

test("regionToLogicalRect maps fractions back to the display's DIP bounds on a scaled secondary monitor", () => {
  // 1920x1080 physical at 125% => 1536x864 DIP, placed to the right of the primary display.
  const bounds = { x: 1920, y: 0, width: 1536, height: 864 };
  const fractions = core.selectionFractions({ x: 480, y: 270, w: 960, h: 540 }, 1920, 1080);
  assert.deepEqual(core.regionToLogicalRect(fractions, bounds), { x: 1920 + 384, y: 216, width: 768, height: 432 });
  // 100% DPI primary display.
  const primary = { x: 0, y: 0, width: 2560, height: 1440 };
  assert.deepEqual(core.regionToLogicalRect(core.selectionFractions({ x: 100, y: 50, w: 1200, h: 600 }, 2560, 1440), primary), { x: 100, y: 50, width: 1200, height: 600 });
  // Negative-origin display (placed left of the primary).
  const left = { x: -1280, y: -200, width: 1280, height: 720 };
  const mapped = core.regionToLogicalRect({ x: 0, y: 0, w: 1, h: 1 }, left);
  assert.deepEqual(mapped, { x: -1280, y: -200, width: 1280, height: 720 });
  assert.equal(core.regionToLogicalRect(null, left), null);
  assert.equal(core.regionToLogicalRect({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0, width: 0, height: 100 }), null);
});

test("cropRectForVideo scales the frozen selection onto the live video frame and keeps encoder-friendly even sizes", () => {
  // Same monitor at 1920x1080 stream: exact quarter crop.
  const fractions = core.selectionFractions({ x: 480, y: 270, w: 960, h: 540 }, 1920, 1080);
  assert.deepEqual(core.cropRectForVideo(fractions, 1920, 1080), { x: 480, y: 270, width: 960, height: 540 });
  // The live stream may come back at a different pixel size than the desktopCapturer thumbnail (e.g. scaled display).
  assert.deepEqual(core.cropRectForVideo(fractions, 3840, 2160), { x: 960, y: 540, width: 1920, height: 1080 });
  // Odd results are expanded/shrunk by one pixel so VP8/VP9 never see an odd canvas dimension.
  const odd = core.cropRectForVideo({ x: 0.1001, y: 0.1001, w: 0.3333, h: 0.3333 }, 1365, 767);
  assert.equal(odd.width % 2, 0);
  assert.equal(odd.height % 2, 0);
  assert.ok(odd.x >= 0 && odd.y >= 0 && odd.x + odd.width <= 1365 && odd.y + odd.height <= 767);
  assert.ok(odd.width >= 2 && odd.height >= 2);
  // Full-screen selection on an odd-sized display shrinks to the largest even rectangle instead of overflowing.
  assert.deepEqual(core.cropRectForVideo({ x: 0, y: 0, w: 1, h: 1 }, 1365, 767), { x: 0, y: 0, width: 1364, height: 766 });
  // A sliver at the right edge still produces at least 2x2 pixels inside the frame.
  const sliver = core.cropRectForVideo({ x: 0.999, y: 0.999, w: 0.001, h: 0.001 }, 1920, 1080);
  assert.ok(sliver.width >= 2 && sliver.height >= 2 && sliver.x + sliver.width <= 1920 && sliver.y + sliver.height <= 1080);
  assert.equal(core.cropRectForVideo(fractions, 0, 1080), null);
  assert.equal(core.cropRectForVideo(null, 1920, 1080), null);
});

test("scaledCropSize downscales to the height cap only: exact 1440p/1080p/720p targets, no upscaling, even sides", () => {
  // Already at or below the cap: never upscaled.
  assert.deepEqual(core.scaledCropSize(1920, 1080, 1080), { width: 1920, height: 1080, scaled: false });
  assert.deepEqual(core.scaledCropSize(1920, 1080, 1440), { width: 1920, height: 1080, scaled: false });
  assert.deepEqual(core.scaledCropSize(960, 540, 1080), { width: 960, height: 540, scaled: false });
  assert.deepEqual(core.scaledCropSize(960, 540, 720), { width: 960, height: 540, scaled: false });
  assert.deepEqual(core.scaledCropSize(1280, 720, 720), { width: 1280, height: 720, scaled: false });
  assert.deepEqual(core.scaledCropSize(1920, 1080, null), { width: 1920, height: 1080, scaled: false });
  assert.deepEqual(core.scaledCropSize(1920, 1080, 0), { width: 1920, height: 1080, scaled: false });
  // 2560x1440 and 4K sources hit the requested caps exactly and keep 16:9.
  assert.deepEqual(core.scaledCropSize(2560, 1440, 1080), { width: 1920, height: 1080, scaled: true });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 720), { width: 1280, height: 720, scaled: true });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 1440), { width: 2560, height: 1440, scaled: false });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 1440), { width: 2560, height: 1440, scaled: true });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 1080), { width: 1920, height: 1080, scaled: true });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 720), { width: 1280, height: 720, scaled: true });
  // Non-16:9/odd ratios: width follows aspect ratio and both sides are even (H.264 yuv420p / VP9 friendly).
  const wide = core.scaledCropSize(3440, 1440, 1080);
  assert.deepEqual(wide, { width: 2580, height: 1080, scaled: true });
  const oddRatio = core.scaledCropSize(1366, 768, 720);
  assert.deepEqual(oddRatio, { width: 1280, height: 720, scaled: true });
  for (const [w, h, cap] of [[1919, 1081, 720], [2560, 1441, 1080], [2559, 1439, 1440], [1365, 767, 720], [1001, 1001, 720]]) {
    const out = core.scaledCropSize(w, h, cap);
    assert.equal(out.width % 2, 0, w + "x" + h + " -> " + JSON.stringify(out));
    assert.equal(out.height % 2, 0, w + "x" + h + " -> " + JSON.stringify(out));
    assert.ok(out.width <= w && out.height <= h, "never upscale");
    assert.ok(Math.abs(out.width / out.height - w / h) / (w / h) < 0.01, "aspect ratio stays within rounding error");
    if (h > cap) assert.equal(out.height, cap); else assert.equal(out.scaled, false);
  }
  // An odd source with "original" is evenized downward rather than left illegal for the encoders.
  assert.deepEqual(core.scaledCropSize(1919, 1079, null), { width: 1918, height: 1078, scaled: false });
  assert.equal(core.scaledCropSize(0, 1080, 720), null);
  assert.deepEqual(core.scaledCropSize(1920, 1080, "bad"), { width: 1920, height: 1080, scaled: false });
});

test("scaledCropSize covers the 2K/4K/8K caps: exact targets, no upscaling on smaller screens, even sides", () => {
  // 4K source: 4K keeps it, 8K never upscales it, lower caps downscale exactly.
  assert.deepEqual(core.scaledCropSize(3840, 2160, 2160), { width: 3840, height: 2160, scaled: false });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 4320), { width: 3840, height: 2160, scaled: false });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 1440), { width: 2560, height: 1440, scaled: true });
  assert.deepEqual(core.scaledCropSize(3840, 2160, 1080), { width: 1920, height: 1080, scaled: true });
  // 8K source: 8K->8K, 8K->4K 3840x2160, 8K->2K 2560x1440, 8K->1080p/720p.
  assert.deepEqual(core.scaledCropSize(7680, 4320, 4320), { width: 7680, height: 4320, scaled: false });
  assert.deepEqual(core.scaledCropSize(7680, 4320, 2160), { width: 3840, height: 2160, scaled: true });
  assert.deepEqual(core.scaledCropSize(7680, 4320, 1440), { width: 2560, height: 1440, scaled: true });
  assert.deepEqual(core.scaledCropSize(7680, 4320, 1080), { width: 1920, height: 1080, scaled: true });
  assert.deepEqual(core.scaledCropSize(7680, 4320, 720), { width: 1280, height: 720, scaled: true });
  // 2K source and ordinary screens: 2K->2K untouched, 4K/8K caps are never upscaled; 2K->1080p/720p works.
  assert.deepEqual(core.scaledCropSize(2560, 1440, 1440), { width: 2560, height: 1440, scaled: false });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 2160), { width: 2560, height: 1440, scaled: false });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 4320), { width: 2560, height: 1440, scaled: false });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 1080), { width: 1920, height: 1080, scaled: true });
  assert.deepEqual(core.scaledCropSize(2560, 1440, 720), { width: 1280, height: 720, scaled: true });
  assert.deepEqual(core.scaledCropSize(1920, 1080, 2160), { width: 1920, height: 1080, scaled: false });
  assert.deepEqual(core.scaledCropSize(1920, 1080, 4320), { width: 1920, height: 1080, scaled: false });
  assert.deepEqual(core.scaledCropSize(960, 540, 4320), { width: 960, height: 540, scaled: false });
  // Odd 8K-ish and ultrawide sources keep even width/height and the ratio within rounding error.
  const odd8k = core.scaledCropSize(7681, 4323, 4320);
  assert.equal(odd8k.height, 4320);
  assert.equal(odd8k.width % 2, 0);
  assert.ok(odd8k.width <= 7680 && Math.abs(odd8k.width / odd8k.height - 7681 / 4323) / (7681 / 4323) < 0.001);
  assert.deepEqual(core.scaledCropSize(5120, 2880, 4320), { width: 5120, height: 2880, scaled: false });
  assert.deepEqual(core.scaledCropSize(7680, 2160, 2160), { width: 7680, height: 2160, scaled: false });
  const ultrawide = core.scaledCropSize(7680, 2160, 1440);
  assert.equal(ultrawide.width, 5120);
  assert.equal(ultrawide.height, 1440);
  assert.equal(ultrawide.scaled, true);
});

test("computeVideoBitsPerSecond uses the ACTUAL output width x height: <=1080p base rates, 2K/4K/8K pixel scaling, 60fps and 150 Mbps cap", () => {
  // Actual encoded canvas sizes, not the selected cap name. Standard/High/Small at 30 and 60 fps.
  const matrix = [
    [[1728, 972], [6_000_000, 12_000_000, 3_000_000], [7_500_000, 15_000_000, 3_750_000]],
    [[1920, 1080], [6_000_000, 12_000_000, 3_000_000], [7_500_000, 15_000_000, 3_750_000]],
    [[2560, 1440], [10_000_000, 20_000_000, 5_000_000], [12_000_000, 25_000_000, 6_000_000]],
    [[3840, 2160], [20_000_000, 40_000_000, 10_000_000], [25_000_000, 50_000_000, 13_000_000]],
    [[7680, 4320], [67_000_000, 134_000_000, 33_000_000], [84_000_000, 150_000_000, 42_000_000]],
  ];
  for (const [[width, height], at30, at60] of matrix) {
    ["standard", "high", "small"].forEach((quality, index) => {
      assert.equal(core.computeVideoBitsPerSecond({ quality, fps: 30, width, height }), at30[index], width + "x" + height + " 30 " + quality);
      assert.equal(core.computeVideoBitsPerSecond({ quality, fps: 60, width, height }), at60[index], width + "x" + height + " 60 " + quality);
      assert.ok(core.computeVideoBitsPerSecond({ quality, fps: 60, width, height }) <= core.MAX_VIDEO_BITS_PER_SECOND);
    });
  }
  // Exactly 1080p pixels is the unchanged base boundary; below/at 1080p the factor is exactly 1 (incl. typical 16:10/4:3/odd crops).
  assert.equal(core.videoBitrateFactor(1920, 1080), 1);
  assert.equal(core.videoBitrateFactor(1728, 972), 1);
  assert.equal(core.videoBitrateFactor(960, 540), 1);
  assert.equal(core.videoBitrateFactor(1440, 1080), 1);
  assert.equal(core.videoBitrateFactor(1280, 1024), 1);
  assert.equal(core.videoBitrateFactor(1919, 1079), 1);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "small", fps: 60, width: 960, height: 540 }), 3_750_000, "existing Original+60fps+Small result is unchanged");
  assert.equal(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 1280, height: 720 }), 12_000_000, "existing 720p High result is unchanged");
  // Just above 1080p starts the sub-linear pixel factor; high-res results quantize to whole Mbps (60fps still x1.25).
  assert.ok(core.videoBitrateFactor(1921, 1080) > 1 && core.videoBitrateFactor(1920, 1081) > 1);
  assert.ok(Math.abs(core.videoBitrateFactor(2560, 1440) - 1.6497) < 0.001);
  assert.ok(Math.abs(core.videoBitrateFactor(3840, 2160) - 3.3404) < 0.001);
  assert.ok(Math.abs(core.videoBitrateFactor(7680, 4320) - 11.1579) < 0.001);
  assert.ok(core.videoBitrateFactor(3840, 2160) < core.videoBitrateFactor(7680, 4320) && core.videoBitrateFactor(3840, 2160) < 4, "sub-linear vs raw pixel ratio 4x/16x");
  assert.equal(core.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1921, height: 1080 }), 6_000_000);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "standard", fps: 60, width: 1921, height: 1080 }), 8_000_000);
  // Odd / non-16:9 dimensions are accepted as actual pixel counts and quantized to whole Mbps above 1080p.
  const odd = core.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1919, height: 1081 });
  assert.equal(odd % 1_000_000, 0);
  assert.ok(odd >= 6_000_000 && odd <= 8_000_000);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 3440, height: 1440 }) % 1_000_000, 0);
  assert.ok(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 3440, height: 1440 }) > 25_000_000);
  // 8K High at 60fps would be ~167 Mbps from the raw formula; it is capped at 150 Mbps. 30fps stays below the cap.
  const raw8kHigh60 = 12_000_000 * 1.25 * core.videoBitrateFactor(7680, 4320);
  assert.ok(raw8kHigh60 > 150_000_000);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "high", fps: 60, width: 7680, height: 4320 }), core.MAX_VIDEO_BITS_PER_SECOND);
  assert.ok(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 7680, height: 4320 }) < core.MAX_VIDEO_BITS_PER_SECOND);
  // Larger actual pixels never lower the budget; more efficient quality profiles keep their ordering.
  for (const quality of ["standard", "high", "small"]) {
    assert.ok(core.computeVideoBitsPerSecond({ quality, fps: 30, width: 3840, height: 2160 }) > core.computeVideoBitsPerSecond({ quality, fps: 30, width: 1920, height: 1080 }));
    assert.ok(core.computeVideoBitsPerSecond({ quality, fps: 60, width: 3840, height: 2160 }) > core.computeVideoBitsPerSecond({ quality, fps: 30, width: 3840, height: 2160 }));
  }
  assert.ok(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 1920, height: 1080 }) > core.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1920, height: 1080 }));
  assert.ok(core.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1920, height: 1080 }) > core.computeVideoBitsPerSecond({ quality: "small", fps: 30, width: 1920, height: 1080 }));
  // Invalid/missing dimensions never scale; unknown quality falls back to standard, only 60fps gets the boost.
  assert.equal(core.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 0, height: 0 }), 12_000_000);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "bogus", fps: 30, width: 3840, height: 2160 }), 20_000_000);
  assert.equal(core.computeVideoBitsPerSecond({ quality: "standard", fps: 45, width: 1920, height: 1080 }), 6_000_000);
  assert.equal(core.computeVideoBitsPerSecond(), 6_000_000);
});

test("clampControlPosition prefers outside the region and stays inside the work area", () => {
  const bar = { width: 430, height: 52 };
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  // Room below: centered under the region.
  assert.deepEqual(core.clampControlPosition({ x: 300, y: 200, width: 500, height: 300 }, workArea, bar), { x: 335, y: 510 });
  // No room below: move above the region.
  assert.deepEqual(core.clampControlPosition({ x: 300, y: 700, width: 500, height: 300 }, workArea, bar), { x: 335, y: 638 });
  // Tall region touching top and bottom: use the right side.
  assert.deepEqual(core.clampControlPosition({ x: 100, y: 0, width: 500, height: 1040 }, workArea, bar), { x: 610, y: 494 });
  // Region filling the right side: use the left side.
  assert.deepEqual(core.clampControlPosition({ x: 800, y: 0, width: 1120, height: 1040 }, workArea, bar), { x: 360, y: 494 });
  // Whole display selected: fallback stays fully inside the work area.
  const full = core.clampControlPosition({ x: 0, y: 0, width: 1920, height: 1040 }, workArea, bar);
  assert.ok(full.x >= 0 && full.y >= 0 && full.x + bar.width <= 1920 && full.y + bar.height <= 1040, JSON.stringify(full));
  // Secondary display with a negative origin and its own taskbar at the bottom.
  const secondary = { x: -1280, y: -200, width: 1280, height: 680 };
  const placed = core.clampControlPosition({ x: -1280, y: -200, width: 1280, height: 680 }, secondary, bar);
  assert.ok(placed.x >= -1280 && placed.y >= -200 && placed.x + bar.width <= 0 && placed.y + bar.height <= 480, JSON.stringify(placed));
});

test("dockedControlPosition pins the bar to a chosen display edge: top/bottom horizontally centred, right/left vertically centred", () => {
  const bar = { width: 840, height: 52 };
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  // Right edge, vertically centred: 16px margin from the right edge of the work area, centred on its height.
  assert.deepEqual(core.dockedControlPosition(primary, bar, "right", 16), { x: 1064, y: 494 });
  // Left edge, vertically centred.
  assert.deepEqual(core.dockedControlPosition(primary, bar, "left", 16), { x: 16, y: 494 });
  // Bottom-centre above the taskbar: 16px margin, horizontally centred with the 840px bar.
  assert.deepEqual(core.dockedControlPosition(primary, bar, "bottom", 16), { x: 540, y: 972 });
  // Same work area, top edge.
  assert.deepEqual(core.dockedControlPosition(primary, bar, "top", 16), { x: 540, y: 16 });
  // Default margin is 16px and the default edge is the bottom.
  assert.deepEqual(core.dockedControlPosition(primary, bar), { x: 540, y: 972 });
  // Secondary display with negative origin and its own taskbar: right edge stays 16px inside that display, vertically centred.
  const secondary = { x: -1280, y: -200, width: 1280, height: 680 };
  assert.deepEqual(core.dockedControlPosition(secondary, bar, "right", 16), { x: -856, y: 114 });
  assert.deepEqual(core.dockedControlPosition(secondary, bar, "bottom", 16), { x: -1060, y: 412 });
  assert.deepEqual(core.dockedControlPosition(secondary, bar, "top", 16), { x: -1060, y: -184 });
  // A work area narrower than the bar never pushes the bar off the left edge, whatever the requested edge.
  const narrow = { x: 100, y: 50, width: 600, height: 400 };
  assert.deepEqual(core.dockedControlPosition(narrow, bar, "bottom", 16), { x: 100, y: 382 });
  assert.deepEqual(core.dockedControlPosition(narrow, bar, "right", 16), { x: 100, y: 224 });
  assert.deepEqual(core.dockedControlPosition(narrow, bar, "left", 16), { x: 100, y: 224 });
  // Degenerate input degrades to the origin instead of NaN.
  assert.deepEqual(core.dockedControlPosition(null, bar, "right", 16), { x: 0, y: 0 });
});

test("cursorInRevealZone reveals the top-docked bar only inside the top strip of the recording display", () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  const bar = { x: 540, y: 16, width: 840, height: 52 };
  // Anywhere in the top strip (down to bar bottom + 24px slack) reveals, even outside the bar's own width.
  assert.equal(core.cursorInRevealZone({ x: 100, y: 0 }, display, bar, 24), true);
  assert.equal(core.cursorInRevealZone({ x: 960, y: 40 }, display, bar, 24), true);
  assert.equal(core.cursorInRevealZone({ x: 1919, y: 92 }, display, bar, 24), true);
  // Below the strip: hidden. Outside the display horizontally: hidden. Above the display: hidden.
  assert.equal(core.cursorInRevealZone({ x: 960, y: 93 }, display, bar, 24), false);
  assert.equal(core.cursorInRevealZone({ x: 1920, y: 10 }, display, bar, 24), false);
  assert.equal(core.cursorInRevealZone({ x: 960, y: -1 }, display, bar, 24), false);
  // Secondary display above/left of the primary with a negative origin.
  const above = { x: -1280, y: -1080, width: 1280, height: 1040 };
  const barAbove = { x: -1060, y: -1064, width: 840, height: 52 };
  assert.equal(core.cursorInRevealZone({ x: -100, y: -1070 }, above, barAbove, 24), true);
  assert.equal(core.cursorInRevealZone({ x: 10, y: -1070 }, above, barAbove, 24), false);
  assert.equal(core.cursorInRevealZone({ x: -100, y: -960 }, above, barAbove, 24), false);
  // Missing/degenerate input never reveals.
  assert.equal(core.cursorInRevealZone(null, display, bar, 24), false);
  assert.equal(core.cursorInRevealZone({ x: 0, y: 0 }, display, null, 24), false);
});

test("recorder state machine: countdown -> recording <-> paused -> saving -> saved without counting paused time", () => {
  let s = core.createRecorderState();
  assert.equal(s.phase, "idle");
  assert.equal(core.transitionRecorder(s, { type: "PAUSE", now: 10 }), s, "invalid transitions are ignored");
  s = core.transitionRecorder(s, { type: "START", now: 100 });
  assert.equal(s.phase, "countdown");
  assert.equal(core.recorderElapsed(s, 500), 0);
  s = core.transitionRecorder(s, { type: "PAUSE", now: 200 });
  assert.equal(s.phase, "countdown", "cannot pause before recording begins");
  s = core.transitionRecorder(s, { type: "COUNTDOWN_DONE", now: 3100 });
  assert.deepEqual(s, { phase: "recording", elapsedMs: 0, activeSince: 3100 });
  assert.equal(core.recorderElapsed(s, 4100), 1000);
  s = core.transitionRecorder(s, { type: "PAUSE", now: 5100 });
  assert.deepEqual(s, { phase: "paused", elapsedMs: 2000, activeSince: 0 });
  assert.equal(core.recorderElapsed(s, 60_000), 2000, "paused time never advances the timer");
  s = core.transitionRecorder(s, { type: "PAUSE", now: 61_000 });
  assert.equal(s.phase, "paused");
  s = core.transitionRecorder(s, { type: "RESUME", now: 70_000 });
  assert.deepEqual(s, { phase: "recording", elapsedMs: 2000, activeSince: 70_000 });
  assert.equal(core.recorderElapsed(s, 73_500), 5500);
  // Stopping straight from recording.
  assert.deepEqual(core.transitionRecorder(s, { type: "STOP", now: 73_500 }), { phase: "saving", elapsedMs: 5500, activeSince: 0 });
  // Stopping while paused keeps the accumulated duration.
  const paused = core.transitionRecorder(s, { type: "PAUSE", now: 72_000 });
  assert.deepEqual(core.transitionRecorder(paused, { type: "STOP", now: 99_000 }), { phase: "saving", elapsedMs: 4000, activeSince: 0 });
  const saving = core.transitionRecorder(s, { type: "STOP", now: 73_500 });
  assert.equal(core.transitionRecorder(saving, { type: "SAVED" }).phase, "saved");
  assert.equal(core.transitionRecorder(saving, { type: "SAVED" }).elapsedMs, 5500);
  assert.equal(core.recorderElapsed(core.transitionRecorder(saving, { type: "SAVED" }), 999_999), 5500);
});

test("recorder state machine: cancel/fail are terminal, reset returns to idle, saving rejects late cancels from other phases", () => {
  let s = core.createRecorderState();
  s = core.transitionRecorder(s, { type: "SAVED" });
  assert.equal(s.phase, "idle", "cannot save from idle");
  const countdown = core.transitionRecorder(s, { type: "START", now: 0 });
  const cancelled = core.transitionRecorder(countdown, { type: "CANCEL", now: 500 });
  assert.equal(cancelled.phase, "cancelled");
  assert.equal(core.transitionRecorder(cancelled, { type: "COUNTDOWN_DONE", now: 600 }).phase, "cancelled", "late async completion cannot revive a cancelled recording");
  assert.equal(core.transitionRecorder(cancelled, { type: "RESET" }).phase, "idle");
  const recording = core.transitionRecorder(countdown, { type: "COUNTDOWN_DONE", now: 3000 });
  const failed = core.transitionRecorder(recording, { type: "FAIL", now: 4500 });
  assert.deepEqual(failed, { phase: "failed", elapsedMs: 1500, activeSince: 0 });
  assert.equal(core.transitionRecorder(failed, { type: "START", now: 5000 }).phase, "failed");
  const paused = core.transitionRecorder(recording, { type: "PAUSE", now: 4000 });
  const cancelledPaused = core.transitionRecorder(paused, { type: "CANCEL", now: 9000 });
  assert.deepEqual(cancelledPaused, { phase: "cancelled", elapsedMs: 1000, activeSince: 0 });
  const saving = core.transitionRecorder(recording, { type: "STOP", now: 4000 });
  assert.equal(core.transitionRecorder(saving, { type: "RESUME", now: 4100 }).phase, "saving");
  assert.equal(core.transitionRecorder(saving, { type: "FAIL", now: 4100 }).phase, "failed");
  assert.equal(core.transitionRecorder(undefined, { type: "START", now: 0 }).phase, "countdown");
});
