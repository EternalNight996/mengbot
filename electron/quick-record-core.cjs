// Pure helpers shared by the MengBot region recorder main process and its sandboxed control-bar renderer.
// UMD on purpose: main.mjs require()s it, quick-record.html loads it as a plain <script> (the renderer is sandboxed).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.QuickRecordCore = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_RECORDING_MS = 30 * 60 * 1000;
  const DEFAULT_COUNTDOWN_MS = 3000;
  const DEFAULT_FPS = 30;
  const DEFAULT_VIDEO_BPS = 6_000_000;
  const DEFAULT_AUDIO_BPS = 128_000;
  const MAX_RECORDING_BYTES = 2 * 1024 * 1024 * 1024;
  // Recording video bitrate is a function of the ACTUAL encoded canvas size, the quality profile and the frame rate.
  // <=1080p pixels keep the historical base rates; larger outputs grow sub-linearly by (pixels/1080p)^0.87, then 60fps
  // adds 1.25x and every profile is capped at 150 Mbps. High-resolution budgets round to whole Mbps.
  const VIDEO_BITRATE_REFERENCE_PIXELS = 1920 * 1080;
  const VIDEO_BITRATE_PIXEL_EXPONENT = 0.87;
  const VIDEO_BITRATE_FPS_FACTOR = Object.freeze({ 30: 1, 60: 1.25 });
  const MAX_VIDEO_BITS_PER_SECOND = 150_000_000;
  const QUALITY_BASE_BITS_PER_SECOND = Object.freeze({ standard: 6_000_000, high: 12_000_000, small: 3_000_000 });
  // The recorder always encodes a reliable WebM intermediate. With live audio it asks for Opus alongside VP9/VP8; a
  // video-only recording keeps the plain candidates. The main process later converts the saved WebM to H.264/AAC MP4.
  const RECORDING_MIME_CANDIDATES = [
    "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm",
  ];
  /** First browser-supported recorder MIME; audio recordings prefer the candidates that explicitly carry Opus. */
  function preferredRecordingMime(hasAudio, isSupported) {
    for (const candidate of RECORDING_MIME_CANDIDATES) {
      if (!hasAudio && candidate.includes("opus")) continue;
      if (isSupported(candidate)) return candidate;
    }
    return "";
  }
  const TERMINAL_PHASES = new Set(["saved", "cancelled", "failed"]);

  const pad2 = (value) => String(value).padStart(2, "0");

  /** Elapsed recording time as mm:ss, or hh:mm:ss from one hour on. */
  function formatElapsed(ms) {
    const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return hours > 0 ? pad2(hours) + ":" + pad2(minutes) + ":" + pad2(seconds) : pad2(minutes) + ":" + pad2(seconds);
  }

  /** MengBot-录屏-YYYYMMDD-HHMMSS.webm (or .mp4 for the finished recording) in local time. */
  function recordFileName(date, extension = "webm") {
    const value = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (Number.isNaN(value.getTime())) throw new RangeError("invalid recording date");
    const suffix = String(extension || "webm").toLowerCase();
    if (!/^[a-z0-9]{2,5}$/.test(suffix)) throw new RangeError("invalid recording extension");
    return "MengBot-录屏-" + value.getFullYear() + pad2(value.getMonth() + 1) + pad2(value.getDate()) + "-" + pad2(value.getHours()) + pad2(value.getMinutes()) + pad2(value.getSeconds()) + "." + suffix;
  }

  /** Selection in frozen-capture pixels -> fractions of the selected display, clamped to its edges. */
  function selectionFractions(rect, captureWidth, captureHeight) {
    const cw = Number(captureWidth), ch = Number(captureHeight);
    if (!(cw > 0) || !(ch > 0)) return null;
    if (!rect) return null;
    const x = Number(rect.x), y = Number(rect.y), w = Number(rect.w ?? rect.width), h = Number(rect.h ?? rect.height);
    if (![x, y, w, h].every(Number.isFinite) || w === 0 || h === 0) return null;
    const left = Math.max(0, Math.min(cw, Math.min(x, x + w)));
    const right = Math.max(0, Math.min(cw, Math.max(x, x + w)));
    const top = Math.max(0, Math.min(ch, Math.min(y, y + h)));
    const bottom = Math.max(0, Math.min(ch, Math.max(y, y + h)));
    if (right - left <= 0 || bottom - top <= 0) return null;
    return { x: left / cw, y: top / ch, w: (right - left) / cw, h: (bottom - top) / ch };
  }

  /** Fractions of a display -> screen DIP rectangle (what the control bar positions itself against). */
  function regionToLogicalRect(fractions, displayBounds) {
    if (!fractions || !displayBounds) return null;
    const bx = Number(displayBounds.x) || 0, by = Number(displayBounds.y) || 0;
    const width = Number(displayBounds.width), height = Number(displayBounds.height);
    if (!(width > 0) || !(height > 0)) return null;
    return { x: bx + fractions.x * width, y: by + fractions.y * height, width: fractions.w * width, height: fractions.h * height };
  }

  /** Fractions of the live video frame -> integer pixel crop for the offscreen canvas. Width/height are kept even for VP8/VP9. */
  function cropRectForVideo(fractions, videoWidth, videoHeight) {
    const vw = Math.floor(Number(videoWidth)), vh = Math.floor(Number(videoHeight));
    if (!fractions || !(vw >= 2) || !(vh >= 2)) return null;
    if (![fractions.x, fractions.y, fractions.w, fractions.h].every(Number.isFinite)) return null;
    if (fractions.w <= 0 || fractions.h <= 0) return null;
    const evenSpan = (start, span, limit) => {
      let a = Math.max(0, Math.min(limit - 2, Math.round(start)));
      let b = Math.max(a + 2, Math.min(limit, Math.round(start + span)));
      if ((b - a) % 2 !== 0) { if (b + 1 <= limit) b += 1; else if (a - 1 >= 0) a -= 1; else b -= 1; }
      return { start: a, size: b - a };
    };
    const horizontal = evenSpan(fractions.x * vw, fractions.w * vw, vw);
    const vertical = evenSpan(fractions.y * vh, fractions.h * vh, vh);
    return { x: horizontal.start, y: vertical.start, width: horizontal.size, height: vertical.size };
  }

  /**
   * Downscale-only canvas target for a cropped source frame. The cap is a maximum height; narrower/shorter sources are
   * never upscaled. Width follows the source aspect ratio, and both sides are rounded to even pixels for VP8/VP9 and
   * H.264 yuv420p. Passing no cap (or 0) keeps the source size (evenized if a caller hands in an odd-sized frame).
   */
  function scaledCropSize(sourceWidth, sourceHeight, maxHeight) {
    const width = Math.floor(Number(sourceWidth)), height = Math.floor(Number(sourceHeight));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) return null;
    const evenFloor = (value) => Math.max(2, Math.floor(value / 2) * 2);
    const originalWidth = evenFloor(width), originalHeight = evenFloor(height);
    const cap = Number(maxHeight);
    if (!Number.isFinite(cap) || cap <= 0) return { width: originalWidth, height: originalHeight, scaled: false };
    const limit = evenFloor(cap);
    if (height <= limit) return { width: originalWidth, height: originalHeight, scaled: false };
    const factor = limit / height;
    const targetWidth = Math.max(2, Math.min(originalWidth, Math.round((width * factor) / 2) * 2));
    return { width: targetWidth, height: limit, scaled: targetWidth !== width || limit !== height };
  }

  /** Pixel factor from the real output dimensions; anything at or below 1920x1080 (or invalid) is exactly 1. */
  function videoBitrateFactor(width, height) {
    const w = Number(width), h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 1;
    const pixels = w * h;
    if (pixels <= VIDEO_BITRATE_REFERENCE_PIXELS) return 1;
    return Math.pow(pixels / VIDEO_BITRATE_REFERENCE_PIXELS, VIDEO_BITRATE_PIXEL_EXPONENT);
  }

  /**
   * MediaRecorder videoBitsPerSecond for the frame that will actually be encoded (after the resolution cap/scaling).
   * quality: standard|high|small (defaults standard), fps: 30|60 (only 60 boosts), width/height: actual output canvas px.
   * 1728x972 / 1920x1080 -> 6/12/3 Mbps; 2560x1440 -> 10/20/5; 3840x2160 -> 20/40/10; 7680x4320 -> 67/134/33 (30fps).
   */
  function computeVideoBitsPerSecond(options) {
    const input = options && typeof options === "object" ? options : {};
    const base = QUALITY_BASE_BITS_PER_SECOND[input.quality] || QUALITY_BASE_BITS_PER_SECOND.standard;
    const fpsFactor = Number(input.fps) === 60 ? VIDEO_BITRATE_FPS_FACTOR[60] : VIDEO_BITRATE_FPS_FACTOR[30];
    const factor = videoBitrateFactor(input.width, input.height);
    const raw = base * fpsFactor * factor;
    const rounded = factor > 1 ? Math.round(raw / 1_000_000) * 1_000_000 : Math.round(raw);
    return Math.min(MAX_VIDEO_BITS_PER_SECOND, rounded);
  }

  /**
   * Fixed dock position for the floating control bar on the display work area, with a small margin so it never
   * chases the selected region:
   * - "bottom" / "top": horizontally centred on that edge (bottom sits above the taskbar);
   * - "right" / "left": vertically centred on that edge (the default is bottom).
   */
  function dockedControlPosition(workArea, barSize, edge, margin) {
    const area = workArea && typeof workArea === "object" ? workArea : null;
    const size = barSize && typeof barSize === "object" ? barSize : null;
    if (!area || !size) return { x: 0, y: 0 };
    const bw = Math.max(0, Math.round(Number(size.width) || 0));
    const bh = Math.max(0, Math.round(Number(size.height) || 0));
    const ax = Number(area.x) || 0, ay = Number(area.y) || 0;
    const aw = Math.max(0, Number(area.width) || 0), ah = Math.max(0, Number(area.height) || 0);
    const gap = Number.isFinite(Number(margin)) ? Math.max(0, Math.round(Number(margin))) : 16;
    const maxX = Math.max(ax, ax + aw - bw);
    const maxY = Math.max(ay, ay + ah - bh);
    const centredX = Math.round(ax + Math.max(0, aw - bw) / 2);
    const centredY = Math.round(ay + Math.max(0, ah - bh) / 2);
    if (edge === "right") return { x: Math.max(ax, maxX - gap), y: centredY };
    if (edge === "left") return { x: Math.min(ax + gap, maxX), y: centredY };
    if (edge === "top") return { x: centredX, y: Math.min(ay + gap, maxY) };
    return { x: centredX, y: Math.max(ay, maxY - gap) };
  }

  /**
   * Auto-hide reveal test for the docked control bar: true while the pointer is inside the top strip of the recording
   * display that reaches from the display's top edge down past the bar (bar bottom + slack), across that display's width.
   */
  function cursorInRevealZone(point, displayBounds, barRect, slack) {
    if (!point || !displayBounds || !barRect) return false;
    const px = Number(point.x), py = Number(point.y);
    const dx = Number(displayBounds.x) || 0, dy = Number(displayBounds.y) || 0;
    const dw = Math.max(0, Number(displayBounds.width) || 0);
    const extra = Number.isFinite(Number(slack)) ? Math.max(0, Number(slack)) : 24;
    const zoneBottom = (Number(barRect.y) || 0) + Math.max(0, Number(barRect.height) || 0) + extra;
    return px >= dx && px < dx + dw && py >= dy && py <= zoneBottom;
  }

  /** Place the floating control bar beside the region: below, above, right, left, then clamped inside the work area. */
  function clampControlPosition(region, workArea, barSize) {
    const gap = 10;
    const bw = Math.round(barSize.width), bh = Math.round(barSize.height);
    const fits = (x, y) => x >= workArea.x && y >= workArea.y && x + bw <= workArea.x + workArea.width && y + bh <= workArea.y + workArea.height;
    const centeredX = region.x + region.width / 2 - bw / 2;
    const centeredY = region.y + region.height / 2 - bh / 2;
    const candidates = [
      { x: centeredX, y: region.y + region.height + gap },
      { x: centeredX, y: region.y - gap - bh },
      { x: region.x + region.width + gap, y: centeredY },
      { x: region.x - gap - bw, y: centeredY },
    ];
    for (const candidate of candidates) {
      if (fits(candidate.x, candidate.y)) return { x: Math.round(candidate.x), y: Math.round(candidate.y) };
    }
    const clamp = (value, low, high) => Math.round(Math.min(Math.max(low, high), Math.max(low, value)));
    return {
      x: clamp(centeredX, workArea.x, workArea.x + workArea.width - bw),
      y: clamp(region.y + region.height + gap, workArea.y, workArea.y + workArea.height - bh),
    };
  }

  function createRecorderState() {
    return { phase: "idle", elapsedMs: 0, activeSince: 0 };
  }

  /**
   * Recording state machine: idle -> countdown -> recording <-> paused -> saving -> saved.
   * Any active phase can go to cancelled/failed. elapsedMs only accumulates while recording (paused time is excluded).
   */
  function transitionRecorder(state, action) {
    const current = state || createRecorderState();
    const phase = current.phase;
    const type = action && action.type;
    const now = Number(action && action.now);
    const clock = Number.isFinite(now) ? now : 0;
    const accumulated = phase === "recording" ? current.elapsedMs + Math.max(0, clock - current.activeSince) : current.elapsedMs;
    if (type === "RESET") return createRecorderState();
    if (TERMINAL_PHASES.has(phase)) return current;
    switch (type) {
      case "START":
        return phase === "idle" ? { phase: "countdown", elapsedMs: 0, activeSince: 0 } : current;
      case "COUNTDOWN_DONE":
        return phase === "countdown" ? { phase: "recording", elapsedMs: 0, activeSince: clock } : current;
      case "PAUSE":
        return phase === "recording" ? { phase: "paused", elapsedMs: accumulated, activeSince: 0 } : current;
      case "RESUME":
        return phase === "paused" ? { phase: "recording", elapsedMs: current.elapsedMs, activeSince: clock } : current;
      case "STOP":
        return phase === "recording" || phase === "paused" ? { phase: "saving", elapsedMs: accumulated, activeSince: 0 } : current;
      case "SAVED":
        return phase === "saving" ? { phase: "saved", elapsedMs: current.elapsedMs, activeSince: 0 } : current;
      case "CANCEL":
        return { phase: "cancelled", elapsedMs: accumulated, activeSince: 0 };
      case "FAIL":
        return { phase: "failed", elapsedMs: accumulated, activeSince: 0 };
      default:
        return current;
    }
  }

  /** Live elapsed time for the timer label (frozen while paused/saving/saved). */
  function recorderElapsed(state, now) {
    if (!state) return 0;
    const clock = Number.isFinite(Number(now)) ? Number(now) : 0;
    return state.phase === "recording" ? state.elapsedMs + Math.max(0, clock - state.activeSince) : state.elapsedMs;
  }

  return {
    MAX_RECORDING_MS, DEFAULT_COUNTDOWN_MS, DEFAULT_FPS, DEFAULT_VIDEO_BPS, DEFAULT_AUDIO_BPS, MAX_RECORDING_BYTES, RECORDING_MIME_CANDIDATES,
    VIDEO_BITRATE_REFERENCE_PIXELS, VIDEO_BITRATE_PIXEL_EXPONENT, VIDEO_BITRATE_FPS_FACTOR, MAX_VIDEO_BITS_PER_SECOND, QUALITY_BASE_BITS_PER_SECOND, videoBitrateFactor, computeVideoBitsPerSecond,
    preferredRecordingMime, formatElapsed, recordFileName, selectionFractions, regionToLogicalRect, cropRectForVideo, scaledCropSize, clampControlPosition, dockedControlPosition, cursorInRevealZone,
    createRecorderState, transitionRecorder, recorderElapsed,
  };
});
