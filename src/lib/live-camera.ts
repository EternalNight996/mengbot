// Camera capture for the SeedRealtime AV call. Only the user explicitly enabling camera mode starts this path; the
// microphone/audio path never touches the camera. Frames are drawn locally, compressed to a complete JPEG within the
// shared budget, paced at most 2 FPS (>=500 ms between sends) and handed to the existing bridge socket. Nothing here
// logs or stores pixels. Hiding the page, closing the camera, hanging up or any transport error stops tracks/timers.

import { DOUBAO_AV_JPEG_BUDGET_BYTES, encodeDoubaoAvBase64, isValidDoubaoAvJpeg } from "../../shared/doubao-realtime-wire";

/** Camera uplink pacing: at least 500 ms between sends (the server AV session enforces the same bound again). */
export const LIVE_CAMERA_MIN_INTERVAL_MS = 500;
export const LIVE_CAMERA_MAX_WIDTH = 1280;
export const LIVE_CAMERA_MAX_HEIGHT = 720;
const CAMERA_QUALITIES: readonly number[] = [0.78, 0.72, 0.66, 0.6, 0.54, 0.48, 0.42, 0.36];

export type LiveCameraState = "starting" | "on" | "off" | "denied" | "unavailable" | "error";

/** Manual video sources offered by the floating bar / main call bar. At most one is active at a time. */
export type LiveVideoSource = "camera" | "desktop";
export type LiveVideoSourceStatus = "off" | "preparing" | "on" | "error";

/** What the orb, main call bar and tests read: real states only, never an optimistic "on". */
export interface LiveVideoState {
  camera: LiveVideoSourceStatus;
  desktop: LiveVideoSourceStatus;
  active: LiveVideoSource | null;
  /** The current call can switch to a manual video line at all (MengBot aggregate domestic call). */
  available: boolean;
  /** False when this renderer has no desktop frame bridge (plain browser preview). */
  desktopAvailable?: boolean;
  /** Why manual video is unavailable for this call. */
  reason?: string | null;
  /** Short, privacy-safe result notice of the last source attempt (permission denied, capture stopped, restore). */
  notice?: string | null;
}

/** One state transition of a manual source as reported by the capture controller. */
export interface LiveVideoSourceEvent {
  source: LiveVideoSource | null;
  state: LiveVideoSourceStatus;
  detail?: string;
}

export const LIVE_VIDEO_OFF: Readonly<LiveVideoState> = Object.freeze({
  camera: "off", desktop: "off", active: null, available: false, desktopAvailable: false, reason: null, notice: null,
});

/** Maps the capture controller's finer state to the four button states shared with the orb frame. */
export function liveVideoStatusOfCamera(state: LiveCameraState): LiveVideoSourceStatus {
  if (state === "on") return "on";
  if (state === "starting") return "preparing";
  if (state === "off") return "off";
  return "error";
}

/** Renderer-side result of one main-process desktop capture request (never persisted or logged). */
export interface DesktopFrameResponse {
  ok?: boolean;
  skipped?: boolean;
  code?: string;
  reason?: string;
  image?: Uint8Array | ArrayBuffer | ArrayBufferView;
  mime?: string;
  width?: number;
  height?: number;
  quality?: number;
  displayId?: string | null;
}
export type DesktopFrameCapture = () => Promise<DesktopFrameResponse>;
/** Slightly slower than the shared 500 ms floor so main's own >=500 ms throttle never skips a paced desktop frame. */
export const LIVE_DESKTOP_INTERVAL_MS = 520;

/** A camera problem with a user-facing, privacy-safe sentence (never a track id, frame or key). */
export class LiveCameraError extends Error {
  readonly state: LiveCameraState;
  constructor(state: LiveCameraState, message: string) {
    super(message);
    this.name = "LiveCameraError";
    this.state = state;
  }
}

/** Maps getUserMedia / track failures to a state and a short notice; the call itself continues as pure voice. */
export function cameraFailure(error: unknown): { state: LiveCameraState; message: string } {
  if (error instanceof LiveCameraError) return { state: error.state, message: error.message };
  const name = error && typeof error === "object" && "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return { state: "denied", message: "摄像头权限被拒绝，已降级为纯语音。" };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return { state: "unavailable", message: "没有检测到可用摄像头，已降级为纯语音。" };
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return { state: "unavailable", message: "摄像头无法启动（可能被其他应用占用），已降级为纯语音。" };
  }
  return { state: "error", message: "摄像头不可用，已降级为纯语音。" };
}

/** Fits a source frame inside <=1280x720, keeping its aspect ratio. */
export function fitCameraDimensions(width: number, height: number): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const scale = Math.min(1, LIVE_CAMERA_MAX_WIDTH / width, LIVE_CAMERA_MAX_HEIGHT / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type JpegEncoder = (width: number, height: number, quality: number) => Promise<Uint8Array | null>;

export interface FittedJpeg {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly quality: number;
}

/**
 * Compresses one frame to a complete JPEG within `budget`. Quality drops first, then resolution; a result over budget
 * or not a complete JPEG is rejected rather than sent. Returns null when no attempt fits (caller sends nothing).
 */
export async function fitJpegWithinBudget(
  encode: JpegEncoder, width: number, height: number, budget: number = DOUBAO_AV_JPEG_BUDGET_BYTES,
): Promise<FittedJpeg | null> {
  const fitted = fitCameraDimensions(width, height);
  if (!fitted) return null;
  let w = fitted.width;
  let h = fitted.height;
  for (let round = 0; round < 4; round += 1) {
    for (const quality of CAMERA_QUALITIES) {
      let bytes: Uint8Array | null = null;
      try { bytes = await encode(w, h, quality); } catch { return null; }
      if (bytes && isValidDoubaoAvJpeg(bytes, budget)) return { bytes, width: w, height: h, quality };
    }
    const nextW = Math.max(64, Math.floor(w * 0.75));
    const nextH = Math.max(48, Math.floor(h * 0.75));
    if (nextW >= w || nextH >= h) break;
    w = nextW;
    h = nextH;
  }
  return null;
}

export interface CameraFramePumpOptions {
  /** Captures and compresses one frame now; null means no real picture was available and nothing is sent. */
  grab: () => Promise<Uint8Array | null>;
  /** Hands one complete JPEG to the bridge; true only when actually queued on an open socket. */
  send: (jpeg: Uint8Array) => boolean;
  intervalMs?: number;
  now?: () => number;
  setTimeout?: (handler: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  /** A capture failed (for example the camera was disconnected). The pump stops itself; the call stays audio-only. */
  onError?: (error: unknown) => void;
  /** Numeric diagnostics only: whether a frame was sent and its byte size. Never carries pixels. */
  onFrame?: (result: { sent: boolean; bytes: number }) => void;
}

/**
 * One non-overlapping capture loop. The next capture is scheduled only after the previous one finished, and no faster
 * than `intervalMs` since the last send (or last attempt when nothing was sent), so the gateway never sees >2 FPS from
 * this page. Empty, invalid or oversize frames are dropped without spending a send slot. stop() invalidates pending work.
 */
export class CameraFramePump {
  private readonly grab: CameraFramePumpOptions["grab"];
  private readonly send: CameraFramePumpOptions["send"];
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly schedule: (handler: () => void, ms: number) => unknown;
  private readonly cancel: (handle: unknown) => void;
  private readonly onError?: (error: unknown) => void;
  private readonly onFrame?: (result: { sent: boolean; bytes: number }) => void;
  private readonly budget: number;
  private timer: unknown = null;
  private running = false;
  private generation = 0;
  private lastSentAt = Number.NEGATIVE_INFINITY;

  constructor(options: CameraFramePumpOptions) {
    this.grab = options.grab;
    this.send = options.send;
    this.intervalMs = Math.max(LIVE_CAMERA_MIN_INTERVAL_MS, Number.isFinite(options.intervalMs) ? Number(options.intervalMs) : LIVE_CAMERA_MIN_INTERVAL_MS);
    this.now = options.now ?? (() => Date.now());
    this.schedule = options.setTimeout ?? ((handler, ms) => setTimeout(handler, ms));
    this.cancel = options.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.onError = options.onError;
    this.onFrame = options.onFrame;
    this.budget = DOUBAO_AV_JPEG_BUDGET_BYTES;
  }

  get isRunning(): boolean { return this.running; }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.generation += 1;
    this.arm(this.generation, 0);
  }

  stop(): void {
    if (this.timer !== null) { this.cancel(this.timer); this.timer = null; }
    if (!this.running) return;
    this.running = false;
    this.generation += 1;
  }

  private arm(generation: number, delayMs: number): void {
    if (!this.running || generation !== this.generation) return;
    this.timer = this.schedule(() => {
      this.timer = null;
      void this.tick(generation);
    }, Math.max(0, delayMs));
  }

  private async tick(generation: number): Promise<void> {
    if (!this.running || generation !== this.generation) return;
    const startedAt = this.now();
    let jpeg: Uint8Array | null = null;
    try {
      jpeg = await this.grab();
    } catch (error) {
      if (!this.running || generation !== this.generation) return;
      this.running = false;
      this.generation += 1;
      this.onError?.(error);
      return;
    }
    if (!this.running || generation !== this.generation) return;
    let sent = false;
    let bytes = 0;
    if (jpeg && isValidDoubaoAvJpeg(jpeg, this.budget)) {
      bytes = jpeg.byteLength;
      try { sent = this.send(jpeg) === true; } catch { sent = false; }
      // Copy/size only; the frame itself is never retained by the pump.
    }
    const at = this.now();
    if (sent) this.lastSentAt = at;
    this.onFrame?.({ sent, bytes });
    const since = sent ? this.lastSentAt : startedAt;
    const delay = Math.max(0, this.intervalMs - Math.max(0, at - since));
    this.arm(generation, delay);
  }
}

/** One acquired camera: captures JPEG bytes and releases every track/video reference on stop(). */
export interface CameraFeed {
  captureJpeg(): Promise<Uint8Array | null>;
  stop(): void;
}

export interface BrowserCameraDeps {
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  document?: Document;
  createVideo?: () => HTMLVideoElement;
  createCanvas?: () => HTMLCanvasElement;
  budget?: number;
}

function stopStream(stream: MediaStream | null | undefined): void {
  for (const track of stream?.getTracks?.() ?? []) { try { track.stop(); } catch { /* already stopped */ } }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.toBlob !== "function") { resolve(null); return; }
      canvas.toBlob((blob) => resolve(blob ?? null), type, quality);
    } catch { resolve(null); }
  });
}

/**
 * Opens the user's camera on explicit request only ({ audio: false, video: { <=1280x720, ideal 2 fps } }). Every frame
 * is drawn to a local canvas and compressed to a budgeted JPEG; no pixels leave the page except through the caller's send.
 */
export async function acquireBrowserCamera(deps: BrowserCameraDeps = {}): Promise<CameraFeed> {
  const getUserMedia = deps.getUserMedia ?? (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
    ? navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices) : undefined);
  if (!getUserMedia) throw new LiveCameraError("unavailable", "当前环境不支持摄像头，已降级为纯语音。");
  const doc = deps.document ?? (typeof document !== "undefined" ? document : undefined);
  if (!doc) throw new LiveCameraError("unavailable", "当前环境不支持摄像头，已降级为纯语音。");
  const constraints: MediaStreamConstraints = {
    audio: false,
    video: {
      width: { ideal: LIVE_CAMERA_MAX_WIDTH, max: LIVE_CAMERA_MAX_WIDTH },
      height: { ideal: LIVE_CAMERA_MAX_HEIGHT, max: LIVE_CAMERA_MAX_HEIGHT },
      frameRate: { ideal: 2, max: 2 },
    },
  };
  let stream: MediaStream;
  try {
    stream = await getUserMedia(constraints);
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
    // Some cameras reject exact max constraints; fall back to a plain video-only request and downscale locally.
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") stream = await getUserMedia({ audio: false, video: true });
    else throw error;
  }
  const track = stream.getVideoTracks?.()[0];
  if (!track) {
    stopStream(stream);
    throw new LiveCameraError("unavailable", "没有检测到可用摄像头，已降级为纯语音。");
  }
  let video: HTMLVideoElement | null = null;
  let stopped = false;
  try {
    video = deps.createVideo ? deps.createVideo() : doc.createElement("video") as HTMLVideoElement;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    (video as unknown as { srcObject: MediaStream | null }).srcObject = stream;
    const playing = video.play?.();
    if (playing && typeof (playing as Promise<void>).then === "function") await playing;
  } catch {
    stopStream(stream);
    try { if (video) (video as unknown as { srcObject: MediaStream | null }).srcObject = null; } catch { /* already detached */ }
    throw new LiveCameraError("unavailable", "摄像头画面无法启动，已降级为纯语音。");
  }
  const canvas = deps.createCanvas ? deps.createCanvas() : doc.createElement("canvas") as HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null; } catch { ctx = null; }
  if (!ctx) {
    stopStream(stream);
    try { video.pause?.(); (video as unknown as { srcObject: MediaStream | null }).srcObject = null; } catch { /* already detached */ }
    throw new LiveCameraError("unavailable", "摄像头画面无法处理，已降级为纯语音。");
  }
  let ended = false;
  const onEnded = () => { ended = true; };
  try { track.addEventListener?.("ended", onEnded); } catch { /* track state is still checked per capture */ }
  const budget = deps.budget ?? DOUBAO_AV_JPEG_BUDGET_BYTES;
  const release = (): void => {
    if (stopped) return;
    stopped = true;
    ended = true;
    try { track.removeEventListener?.("ended", onEnded); } catch { /* already detached */ }
    stopStream(stream);
    try { video?.pause?.(); } catch { /* already paused */ }
    try { if (video) (video as unknown as { srcObject: MediaStream | null }).srcObject = null; } catch { /* already detached */ }
    video = null;
  };
  return {
    async captureJpeg(): Promise<Uint8Array | null> {
      if (stopped || ended || track.readyState === "ended") throw new LiveCameraError("unavailable", "摄像头已断开，已降级为纯语音。");
      const source = video;
      if (!source) return null;
      const width = Number(source.videoWidth);
      const height = Number(source.videoHeight);
      // No real picture decoded yet: send nothing rather than a blank canvas frame.
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
      const context = ctx;
      const fitted = await fitJpegWithinBudget(async (w, h, quality) => {
        if (stopped || ended) return null;
        canvas.width = w;
        canvas.height = h;
        try { context.drawImage(source, 0, 0, w, h); } catch { return null; }
        const blob = await canvasBlob(canvas, "image/jpeg", quality);
        if (!blob) return null;
        try { return new Uint8Array(await blob.arrayBuffer()); } catch { return null; }
      }, width, height, budget);
      return fitted?.bytes ?? null;
    },
    stop: release,
  };
}

export interface LiveCameraOptions {
  /** Acquires the camera only when start() is called. */
  acquire: () => Promise<CameraFeed>;
  send: (jpeg: Uint8Array) => boolean;
  onState?: (state: LiveCameraState, detail?: string) => void;
  document?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> | null;
  intervalMs?: number;
  now?: () => number;
  setTimeout?: (handler: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

/**
 * Owns one camera feed + its frame pump for a call. start() asks permission and begins capture. stop()/dispose() and a
 * hidden page synchronously stop tracks and timers and clear references; returning to the page never silently reopens
 * the camera. A denied/missing/broken camera reports a notice and leaves the audio call running.
 */
export class LiveCamera {
  private readonly options: LiveCameraOptions;
  private readonly doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> | null;
  private feed: CameraFeed | null = null;
  private pump: CameraFramePump | null = null;
  private listening = false;
  private active = false;
  private disposed = false;
  private stateValue: LiveCameraState = "off";

  constructor(options: LiveCameraOptions) {
    this.options = options;
    this.doc = options.document === undefined
      ? (typeof document !== "undefined" ? document : null)
      : options.document;
  }

  get state(): LiveCameraState { return this.stateValue; }
  get capturing(): boolean { return this.feed !== null && this.pump?.isRunning === true; }

  private emit(state: LiveCameraState, detail?: string): void {
    this.stateValue = state;
    try { this.options.onState?.(state, detail); } catch { /* an observer must never break camera cleanup */ }
  }

  private readonly onVisibility = (): void => {
    if (this.doc?.visibilityState !== "hidden") return;
    if (!this.active && this.feed === null) return;
    this.active = false;
    this.release();
    this.emit("off", "页面已切换到后台，摄像头已关闭。");
  };

  private listen(): void {
    if (!this.doc || this.listening) return;
    try { this.doc.addEventListener("visibilitychange", this.onVisibility); this.listening = true; } catch { this.listening = false; }
  }

  private unlisten(): void {
    if (!this.doc || !this.listening) return;
    try { this.doc.removeEventListener("visibilitychange", this.onVisibility); } catch { /* already gone */ }
    this.listening = false;
  }

  private release(): void {
    this.unlisten();
    const pump = this.pump;
    this.pump = null;
    try { pump?.stop(); } catch { /* already stopped */ }
    const feed = this.feed;
    this.feed = null;
    try { feed?.stop(); } catch { /* tracks already ended */ }
  }

  /** Read through a method: visibility may change while getUserMedia is awaiting permission. */
  private hidden(): boolean { return this.doc?.visibilityState === "hidden"; }

  /** Asks for the camera (getUserMedia only happens here) and starts the paced frame pump. Never throws. */
  async start(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.active && this.feed) return true;
    this.active = true;
    this.emit("starting");
    if (this.hidden()) {
      this.active = false;
      this.emit("off", "页面在后台，摄像头已关闭。");
      return false;
    }
    let feed: CameraFeed;
    try {
      feed = await this.options.acquire();
    } catch (error) {
      this.active = false;
      if (this.disposed) return false;
      const failure = cameraFailure(error);
      this.emit(failure.state, failure.message);
      return false;
    }
    if (this.disposed || !this.active || this.hidden()) {
      try { feed.stop(); } catch { /* already stopped */ }
      if (!this.disposed) { this.active = false; this.emit("off", "页面在后台，摄像头已关闭。"); }
      return false;
    }
    this.feed = feed;
    this.listen();
    const pump = new CameraFramePump({
      grab: () => feed.captureJpeg(),
      send: (jpeg) => this.active && !this.disposed && this.feed === feed ? this.options.send(jpeg) : false,
      intervalMs: this.options.intervalMs ?? LIVE_CAMERA_MIN_INTERVAL_MS,
      ...(this.options.now ? { now: this.options.now } : {}),
      ...(this.options.setTimeout ? { setTimeout: this.options.setTimeout } : {}),
      ...(this.options.clearTimeout ? { clearTimeout: this.options.clearTimeout } : {}),
      onError: (error) => {
        if (this.feed !== feed) return;
        this.active = false;
        this.release();
        const failure = cameraFailure(error);
        this.emit(failure.state, failure.message);
      },
    });
    this.pump = pump;
    this.emit("on");
    pump.start();
    return true;
  }

  /** Closes the camera uplink now; the audio call continues. Optional detail is a short user notice. */
  stop(detail?: string): void {
    const wasActive = this.active || this.feed !== null || this.pump !== null;
    this.active = false;
    this.release();
    if (wasActive || detail !== undefined) this.emit("off", detail);
  }

  /** Final cleanup on hang-up/reset: idempotent, never reopens anything. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const wasActive = this.active || this.feed !== null || this.pump !== null;
    this.active = false;
    this.release();
    if (wasActive) this.emit("off");
  }
}

/** Base64 for the bridge's video_frame control (the raw JPEG bytes never become a data URL or log line). */
export function cameraFrameBase64(jpeg: Uint8Array): string {
  return encodeDoubaoAvBase64(jpeg);
}

/** The Electron preload's in-memory desktop frame bridge, when this is the local desktop app page. */
export function defaultDesktopFrameCapture(): DesktopFrameCapture | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { ogb?: { jarvis?: { captureDesktopFrame?: () => Promise<DesktopFrameResponse> } } }).ogb?.jarvis?.captureDesktopFrame;
  return typeof bridge === "function" ? () => bridge() : null;
}

function desktopBytes(value: DesktopFrameResponse["image"]): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value && ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

/**
 * Wraps the main-process desktop frame provider as a CameraFeed so it shares the exact same JPEG validation, 100 KiB
 * budget, pacing (>=500 ms, paced at 520 ms), bridge video_frame send and lifecycle as the camera. One IPC request is
 * one in-memory frame; stop() discards any late reply and no persistent screen track or main-side resource is retained.
 */
export function acquireDesktopScreenFeed(capture: DesktopFrameCapture): CameraFeed {
  let stopped = false;
  return {
    async captureJpeg(): Promise<Uint8Array | null> {
      if (stopped) return null;
      let result: DesktopFrameResponse;
      try {
        result = await capture();
      } catch {
        if (stopped) return null;
        throw new LiveCameraError("unavailable", "桌面画面采集失败，已降级为纯语音。");
      }
      if (stopped || !result) return null;
      if (result.skipped === true) return null; // main-side pacing/busy: simply no frame this tick
      if (result.ok !== true) {
        const denied = result.code === "permission" || result.code === "denied";
        throw new LiveCameraError(denied ? "denied" : "unavailable", result.reason?.trim() || (denied ? "屏幕录制权限被拒绝或未授权，已降级为纯语音。" : "桌面画面不可用，已降级为纯语音。"));
      }
      const bytes = desktopBytes(result.image);
      return bytes && bytes.byteLength > 0 ? bytes : null; // never send an empty frame
    },
    stop() { stopped = true; },
  };
}
