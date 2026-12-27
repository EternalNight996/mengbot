// Desktop-screen frames for the floating call bar's manual "Desktop" video source.
//
// One on-demand JPEG per call: desktopCapturer prefers the active foreground window (excluding MengBot's own floating
// window), falling back to the display under the cursor when no usable window is available. nativeImage resizes/re-encodes
// it inside the <=1280x720 high-quality budget the camera uses, and the raw JPEG bytes go straight back to the local
// renderer over IPC. Nothing is written to disk, logged, or kept here.
// The renderer's own paced pump (>=500 ms) and the AV session enforce <=2 FPS again; this module also refuses requests
// that arrive less than 500 ms apart or while a capture is still running.

export const DESKTOP_CAPTURE_INTERVAL_MS = 500;
export const DESKTOP_JPEG_BUDGET_BYTES = 100 * 1024;
export const DESKTOP_MAX_WIDTH = 1280;
export const DESKTOP_MAX_HEIGHT = 720;
const DESKTOP_QUALITIES = Object.freeze([0.78, 0.72, 0.66, 0.6, 0.54, 0.48, 0.42, 0.36]);

/** Fits a screen frame inside the shared <=1280x720 box while keeping its aspect ratio. */
export function fitDesktopDimensions(width, height, maxWidth = DESKTOP_MAX_WIDTH, maxHeight = DESKTOP_MAX_HEIGHT) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function isCompleteJpeg(bytes) {
  // Same boundary rule as shared/doubao-realtime-wire.ts isValidDoubaoAvJpeg: SOI + marker prefix + trailing EOI.
  return Boolean(bytes) && bytes.length >= 8 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

/** MengBot's own floating orb/main window must never become the "desktop" the voice model looks at. */
const OWN_WINDOW_TITLES = new Set(["Float", "MengBot"]);
/** The active foreground window Chromium lists first, excluding empty/minimized and MengBot's own windows. */
export function selectActiveWindowSource(sources) {
  const usable = (Array.isArray(sources) ? sources : []).filter((source) => {
    if (!source || !source.thumbnail || source.thumbnail.isEmpty?.() === true) return false;
    const title = typeof source.name === "string" ? source.name.trim() : "";
    if (!title || OWN_WINDOW_TITLES.has(title)) return false;
    const size = typeof source.thumbnail.getSize === "function" ? source.thumbnail.getSize() : null;
    return !size || (Number(size.width) >= 160 && Number(size.height) >= 120);
  });
  return usable[0] ?? null;
}

/** The source for the chosen display, else the first non-empty screen source. */
export function selectDesktopSource(sources, displayId) {
  const usable = (Array.isArray(sources) ? sources : []).filter((source) => source && source.thumbnail && source.thumbnail.isEmpty?.() !== true);
  if (!usable.length) return null;
  if (displayId !== undefined && displayId !== null) {
    const exact = usable.find((source) => String(source.display_id ?? "") === String(displayId));
    if (exact) return exact;
  }
  return usable[0];
}

/**
 * Creates the main-process frame provider. Dependencies are injected so node tests can use fake native images.
 * capture() resolves { ok:true, image:Buffer, width, height, quality, displayId } or { ok:false, code, reason };
 * a request inside the pacing window resolves { ok:true, skipped:true, code:"rate-limited" } (no frame, not an error).
 */
export function createDesktopFrameCapture({
  desktopCapturer, screen, now = () => Date.now(), minIntervalMs = DESKTOP_CAPTURE_INTERVAL_MS,
  budgetBytes = DESKTOP_JPEG_BUDGET_BYTES, maxWidth = DESKTOP_MAX_WIDTH, maxHeight = DESKTOP_MAX_HEIGHT,
} = {}) {
  let lastAt = Number.NEGATIVE_INFINITY;
  let inFlight = false;
  const unavailable = (reason) => ({ ok: false, code: "unavailable", reason });

  async function capture() {
    if (inFlight) return { ok: true, skipped: true, code: "busy" };
    const at = now();
    if (at - lastAt < minIntervalMs) return { ok: true, skipped: true, code: "rate-limited" };
    if (!desktopCapturer || typeof desktopCapturer.getSources !== "function") return unavailable("当前环境不支持采集桌面画面。");
    inFlight = true;
    lastAt = at;
    try {
      let display = null;
      try {
        const cursor = typeof screen?.getCursorScreenPoint === "function" ? screen.getCursorScreenPoint() : null;
        display = cursor && typeof screen?.getDisplayNearestPoint === "function" ? screen.getDisplayNearestPoint(cursor) : null;
        if (!display && typeof screen?.getPrimaryDisplay === "function") display = screen.getPrimaryDisplay();
      } catch { display = null; }
      const scale = Number(display?.scaleFactor) > 0 ? Number(display.scaleFactor) : 1;
      const pixelWidth = Number(display?.size?.width) > 0 ? Number(display.size.width) * scale : maxWidth;
      const pixelHeight = Number(display?.size?.height) > 0 ? Number(display.size.height) * scale : maxHeight;
      const requested = fitDesktopDimensions(pixelWidth, pixelHeight, maxWidth, maxHeight) ?? { width: maxWidth, height: maxHeight };
      const sources = await desktopCapturer.getSources({ types: ["window", "screen"], thumbnailSize: { width: requested.width, height: requested.height }, fetchWindowIcons: false });
      const all = Array.isArray(sources) ? sources : [];
      const windows = all.filter((source) => typeof source?.id === "string" && source.id.startsWith("window:"));
      const screens = all.filter((source) => typeof source?.id === "string" ? source.id.startsWith("screen:") : source?.display_id !== undefined);
      // Official SeedRealtime guidance: share the active window scaled to 720p instead of squeezing a full 1080p
      // desktop, so readable window text survives. Fall back to the screen under the cursor when no window is usable.
      const source = selectActiveWindowSource(windows) ?? selectDesktopSource(screens.length ? screens : all, display?.id);
      if (!source) return unavailable("没有可用的桌面屏幕源，请检查系统的屏幕录制权限。");
      const thumbnail = source.thumbnail;
      if (!thumbnail || typeof thumbnail.toJPEG !== "function") return unavailable("当前桌面画面无法读取，请稍后重试。");
      const raw = typeof thumbnail.getSize === "function" ? thumbnail.getSize() : requested;
      const rawWidth = Math.max(1, Math.round(Number(raw?.width) || requested.width));
      const rawHeight = Math.max(1, Math.round(Number(raw?.height) || requested.height));
      const start = fitDesktopDimensions(rawWidth, rawHeight, maxWidth, maxHeight) ?? { width: Math.min(rawWidth, maxWidth), height: Math.min(rawHeight, maxHeight) };
      let width = start.width;
      let height = start.height;
      for (let round = 0; round < 4; round += 1) {
        let image = null;
        if (width === rawWidth && height === rawHeight) image = thumbnail;
        else if (typeof thumbnail.resize === "function") {
          try { image = thumbnail.resize({ width, height, quality: "good" }); } catch { image = null; }
        }
        if (image && typeof image.toJPEG === "function") {
          for (const quality of DESKTOP_QUALITIES) {
            let jpeg;
            try { jpeg = image.toJPEG(Math.round(quality * 100)); } catch { jpeg = null; }
            if (isCompleteJpeg(jpeg) && jpeg.length <= budgetBytes) {
              return { ok: true, mime: "image/jpeg", image: Buffer.from(jpeg), width, height, quality, displayId: source.display_id === undefined ? null : String(source.display_id) };
            }
          }
        }
        const nextWidth = Math.max(64, Math.floor(width * 0.75));
        const nextHeight = Math.max(48, Math.floor(height * 0.75));
        if (nextWidth >= width || nextHeight >= height) break;
        width = nextWidth;
        height = nextHeight;
      }
      return { ok: false, code: "too-large", reason: "桌面画面无法压缩到每帧 100 KiB 以内，已跳过视频帧。" };
    } catch (error) {
      const message = String(error?.message ?? error ?? "");
      const permission = /denied|permission|not authori[sz]ed|not permitted|consent/i.test(message);
      return permission
        ? { ok: false, code: "permission", reason: "屏幕录制权限被拒绝或未授权，无法共享桌面画面。" }
        : { ok: false, code: "unavailable", reason: "无法采集桌面画面，请稍后重试。" };
    } finally {
      inFlight = false;
    }
  }

  return { capture, state: () => ({ lastAt, minIntervalMs, budgetBytes, maxWidth, maxHeight }) };
}
