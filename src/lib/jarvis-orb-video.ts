// Floating call bar's manual Camera / Desktop buttons. Pure DOM + state mapping, shared with the orb renderer and its
// tests: a click only asks the call owner to toggle; the buttons change state exclusively from real frames published back.
import type { OrbVideoSource, OrbVideoView } from "./jarvis-orb-state";
import type { OrbWords } from "./jarvis-orb-theme";

export interface OrbVideoPaintContext {
  phase: string;
  ending: boolean;
}

export interface OrbVideoControlOptions {
  button: HTMLButtonElement;
  label: HTMLSpanElement;
  source: OrbVideoSource;
  api: { setVideo?(source: OrbVideoSource, enabled: boolean): void } | undefined;
  words: Pick<OrbWords, "camera" | "desktop" | "videoOff" | "videoPreparing" | "videoOn" | "videoError" | "videoCameraOffHint" | "videoCameraOnHint" | "videoDesktopOffHint" | "videoDesktopOnHint" | "videoPreparingHint" | "videoUnavailable">;
  /** Restart the floating strip's quiet countdown when the person operates this button. */
  touchActivity?: () => void;
}

export interface OrbVideoControl {
  /** Paint from a real frame; never called optimistically by the click itself. */
  paint(video: OrbVideoView, context: OrbVideoPaintContext): void;
  /** Requests the next desired state through IPC; returns whether a request was actually sent. */
  toggle(video: OrbVideoView, context: OrbVideoPaintContext): boolean;
}

const statusText = (status: OrbVideoView["camera"], words: OrbVideoControlOptions["words"]): string =>
  status === "on" ? words.videoOn : status === "preparing" ? words.videoPreparing : status === "error" ? words.videoError : words.videoOff;

export function createOrbVideoControl({ button, label, source, api, words, touchActivity }: OrbVideoControlOptions): OrbVideoControl {
  // A plain browser preview / older desktop preload has no video IPC: hide both manual source buttons instead of faking them.
  if (typeof api?.setVideo !== "function") button.hidden = true;
  const unavailableFor = (video: OrbVideoView, context: OrbVideoPaintContext): boolean =>
    context.ending || context.phase !== "live" || !video.available || typeof api?.setVideo !== "function";

  const request = (video: OrbVideoView, context: OrbVideoPaintContext): boolean => {
    if (unavailableFor(video, context)) return false;
    const status = video[source];
    // An active or preparing item turns off; off or error retries/starts. Never claim "on" before the call confirms.
    api?.setVideo?.(source, !(status === "on" || status === "preparing"));
    return true;
  };

  let lastPaintKey = "";
  const paint = (video: OrbVideoView, context: OrbVideoPaintContext): void => {
    const status = video[source];
    const labelText = source === "camera" ? words.camera : words.desktop;
    const pressed = status === "on" || status === "preparing";
    const unavailable = unavailableFor(video, context);
    let hint: string;
    if (unavailable) hint = video.reason || words.videoUnavailable;
    else if (status === "preparing") hint = words.videoPreparingHint;
    else if (status === "error") hint = video.notice || words.videoUnavailable;
    else if (source === "camera") hint = status === "on" ? words.videoCameraOnHint : words.videoCameraOffHint;
    else hint = status === "on" ? words.videoDesktopOnHint : words.videoDesktopOffHint;
    const ariaLabel = labelText + " · " + statusText(status, words);
    const key = [labelText, status, video.active === source ? "1" : "0", unavailable ? "1" : "0", pressed ? "1" : "0", hint, ariaLabel].join("\u0000");
    // Most frames carry the same video state. Writing identical labels/classes/titles anyway would force style
    // and accessibility-tree work every frame, so only the button whose icon state actually changed is touched.
    if (key === lastPaintKey) return;
    lastPaintKey = key;
    if (label.textContent !== labelText) label.textContent = labelText;
    if (button.disabled !== unavailable) button.disabled = unavailable;
    button.dataset.state = status;
    button.dataset.active = video.active === source ? "true" : "false";
    button.classList.toggle("active", status === "on");
    button.classList.toggle("preparing", status === "preparing");
    button.classList.toggle("error", status === "error");
    button.setAttribute("aria-pressed", String(pressed));
    button.setAttribute("aria-label", ariaLabel);
    button.title = hint;
  };

  // The renderer's frame is the single source of truth. Keep it on the control instance for click handling.
  let latestVideo: OrbVideoView = { camera: "off", desktop: "off", active: null, available: false };
  let latestContext: OrbVideoPaintContext = { phase: "idle", ending: true };
  const control: OrbVideoControl = {
    paint(video, context) {
      latestVideo = video;
      latestContext = context;
      paint(video, context);
    },
    toggle(video, context) {
      return request(video, context);
    },
  };
  // Click handler reads the latest painted frame/context captured by the control, never the initial placeholder.
  button.addEventListener("click", () => {
    touchActivity?.();
    control.toggle(latestVideo, latestContext);
  });
  return control;
}
