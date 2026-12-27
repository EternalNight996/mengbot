// @vitest-environment happy-dom
// The real orb.html buttons driven by the same controller src/orb.ts uses. Covers labels/icons, real-state highlighting,
// disabled/unavailable states, live frame updates and the fixed IPC toggle requests.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORB_VIDEO_OFF, orbVideoView, type OrbVideoView } from "./jarvis-orb-state";
import { ORB_WORDS } from "./jarvis-orb-theme";
import { createOrbVideoControl, type OrbVideoControl } from "./jarvis-orb-video";

const html = readFileSync("orb.html", "utf8");
const body = html.match(/<body>([\s\S]*?)<\/body>/)?.[1]?.replace(/<script[\s\S]*?<\/script>/g, "") ?? "";
const words = ORB_WORDS.zh;
const live = { phase: "live", ending: false };

function setup(withApi = true) {
  document.body.innerHTML = body;
  const cameraButton = document.getElementById("video-camera") as HTMLButtonElement;
  const desktopButton = document.getElementById("video-desktop") as HTMLButtonElement;
  const api = withApi ? { setVideo: vi.fn() } : undefined;
  const touchCamera = vi.fn();
  const touchDesktop = vi.fn();
  const camera = createOrbVideoControl({ button: cameraButton, label: document.getElementById("video-camera-label") as HTMLSpanElement, source: "camera", api, words, touchActivity: touchCamera });
  const desktop = createOrbVideoControl({ button: desktopButton, label: document.getElementById("video-desktop-label") as HTMLSpanElement, source: "desktop", api, words, touchActivity: touchDesktop });
  return { cameraButton, desktopButton, api, camera, desktop, touchCamera, touchDesktop };
}
const video = (over: Partial<OrbVideoView> = {}): OrbVideoView => orbVideoView({ ...ORB_VIDEO_OFF, available: true, ...over });
const paintBoth = (camera: OrbVideoControl, desktop: OrbVideoControl, state: OrbVideoView, context = live) => { camera.paint(state, context); desktop.paint(state, context); };

beforeEach(() => { document.body.innerHTML = ""; });

describe("floating call bar Camera / Desktop buttons", () => {
  it("renders two icon buttons in the bottom control row without removing Mute, Hang up, Expand or Settings", () => {
    const { cameraButton, desktopButton } = setup();
    expect([...document.querySelectorAll(".controls > button")].map((button) => button.id)).toEqual([
      "mute", "video-camera", "video-desktop", "hangup", "expand", "open-settings",
    ]);
    expect(cameraButton.querySelector("svg")).not.toBeNull();
    expect(desktopButton.querySelector("svg")).not.toBeNull();
    expect(cameraButton.hidden).toBe(false);
    expect(desktopButton.hidden).toBe(false);
    expect(cameraButton.getAttribute("aria-pressed")).toBe("false");
    expect(cameraButton.classList.contains("video")).toBe(true);
    expect(desktopButton.dataset.source).toBe("desktop");
  });

  it("paints real off/preparing/on/error states, exclusive highlighting and clear labels/tooltips as frames arrive without reopening", () => {
    const { camera, desktop, cameraButton, desktopButton } = setup();
    paintBoth(camera, desktop, video());
    expect(document.getElementById("video-camera-label")?.textContent).toBe("摄像头");
    expect(document.getElementById("video-desktop-label")?.textContent).toBe("桌面");
    expect(cameraButton.disabled).toBe(false);
    expect(cameraButton.dataset.state).toBe("off");
    expect(cameraButton.getAttribute("aria-pressed")).toBe("false");
    expect(cameraButton.classList.contains("active")).toBe(false);
    expect(cameraButton.title).toBe(words.videoCameraOffHint);
    expect(cameraButton.title).toContain("SeedRealtime");
    expect(desktopButton.title).toBe(words.videoDesktopOffHint);
    expect(desktopButton.title).toContain("≤2 FPS");
    expect(cameraButton.getAttribute("aria-label")).toBe("摄像头 · 关");

    // Host publishes preparing while switching Seeduplex -> SeedRealtime: engaged but not yet pretending to be on.
    paintBoth(camera, desktop, video({ camera: "preparing", active: "camera" }));
    expect(cameraButton.dataset.state).toBe("preparing");
    expect(cameraButton.dataset.active).toBe("true");
    expect(cameraButton.getAttribute("aria-pressed")).toBe("true");
    expect(cameraButton.classList.contains("preparing")).toBe(true);
    expect(cameraButton.classList.contains("active")).toBe(false);
    expect(cameraButton.title).toBe(words.videoPreparingHint);
    expect(desktopButton.dataset.state).toBe("off");
    expect(desktopButton.dataset.active).toBe("false");

    // Real capture confirmed: green active highlight, the other source off.
    paintBoth(camera, desktop, video({ camera: "on", active: "camera" }));
    expect(cameraButton.dataset.state).toBe("on");
    expect(cameraButton.classList.contains("active")).toBe(true);
    expect(cameraButton.classList.contains("preparing")).toBe(false);
    expect(cameraButton.getAttribute("aria-pressed")).toBe("true");
    expect(cameraButton.title).toBe(words.videoCameraOnHint);
    expect(desktopButton.getAttribute("aria-pressed")).toBe("false");
    expect(desktopButton.classList.contains("active")).toBe(false);

    // A later frame switches the highlight to Desktop (no window reload, no stale camera highlight).
    paintBoth(camera, desktop, video({ desktop: "preparing", active: "desktop" }));
    expect(cameraButton.dataset.state).toBe("off");
    expect(cameraButton.dataset.active).toBe("false");
    expect(cameraButton.classList.contains("active")).toBe(false);
    expect(desktopButton.dataset.state).toBe("preparing");
    expect(desktopButton.dataset.active).toBe("true");
    expect(desktopButton.classList.contains("preparing")).toBe(true);
    paintBoth(camera, desktop, video({ desktop: "on", active: "desktop" }));
    expect(desktopButton.dataset.state).toBe("on");
    expect(desktopButton.classList.contains("active")).toBe(true);
    expect(desktopButton.getAttribute("aria-pressed")).toBe("true");
    expect(desktopButton.title).toBe(words.videoDesktopOnHint);
    expect(cameraButton.classList.contains("active")).toBe(false);

    // Permission denial / missing source: red error state, not pressed/active, specific notice in the tooltip.
    paintBoth(camera, desktop, video({ desktop: "error", active: null, notice: "屏幕录制权限被拒绝或未授权，无法共享桌面画面。" }));
    expect(desktopButton.dataset.state).toBe("error");
    expect(desktopButton.classList.contains("error")).toBe(true);
    expect(desktopButton.classList.contains("active")).toBe(false);
    expect(desktopButton.getAttribute("aria-pressed")).toBe("false");
    expect(desktopButton.title).toBe("屏幕录制权限被拒绝或未授权，无法共享桌面画面。");
    expect(desktopButton.disabled).toBe(false); // clicking again retries

    // Back to both off after stop/hang-up reset.
    paintBoth(camera, desktop, video());
    expect(cameraButton.classList.contains("active")).toBe(false);
    expect(desktopButton.classList.contains("error")).toBe(false);
    expect(desktopButton.dataset.state).toBe("off");
  });

  it("clicks send fixed source/desired-state IPC without optimistic lighting; active/preparing toggle off, off/error toggle on, and interaction refreshes the strip", () => {
    const { camera, desktop, cameraButton, desktopButton, api, touchCamera, touchDesktop } = setup();
    const cameraRequests = () => (api!.setVideo as ReturnType<typeof vi.fn>).mock.calls.filter((call) => call[0] === "camera").map((call) => call[1]);
    paintBoth(camera, desktop, video());
    cameraButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("camera", true);
    expect(touchCamera).toHaveBeenCalledTimes(1);
    // No optimistic "on": only a real frame can change this button.
    expect(cameraButton.dataset.state).toBe("off");
    expect(cameraButton.getAttribute("aria-pressed")).toBe("false");

    paintBoth(camera, desktop, video({ camera: "preparing", active: "camera" }));
    cameraButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("camera", false); // cancel while preparing
    paintBoth(camera, desktop, video({ camera: "on", active: "camera" }));
    cameraButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("camera", false); // stop active
    expect(cameraButton.dataset.state).toBe("on"); // still on until the host confirms off
    // Desktop can be requested while camera is active; the call owner closes camera first (mutual exclusion there).
    desktopButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("desktop", true);
    expect(touchDesktop).toHaveBeenCalledTimes(1);

    paintBoth(camera, desktop, video({ desktop: "preparing", active: "desktop" }));
    desktopButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("desktop", false);
    paintBoth(camera, desktop, video({ desktop: "on", active: "desktop" }));
    desktopButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("desktop", false);
    expect(desktopButton.dataset.state).toBe("on");
    // Error retries with enabled=true; never a stuck button.
    paintBoth(camera, desktop, video({ desktop: "error", active: null, notice: "桌面画面不可用" }));
    desktopButton.click();
    expect(api!.setVideo).toHaveBeenLastCalledWith("desktop", true);
    expect(cameraRequests()).toEqual([true, false, false]);
  });

  it("disables with the real reason when video is unavailable or the call is not live/ending, and hides both buttons without the IPC bridge", () => {
    const { camera, desktop, cameraButton, desktopButton, api } = setup();
    const unavailable = video({ available: false, reason: "上游未授权" });
    paintBoth(camera, desktop, unavailable);
    expect(cameraButton.disabled).toBe(true);
    expect(desktopButton.disabled).toBe(true);
    expect(cameraButton.title).toBe("上游未授权");
    expect(desktopButton.title).toBe("上游未授权");
    expect(cameraButton.getAttribute("aria-pressed")).toBe("false");
    cameraButton.click(); desktopButton.click();
    expect(api!.setVideo).not.toHaveBeenCalled();
    // Non-live phases are disabled too; a later real live frame re-enables without recreating anything.
    paintBoth(camera, desktop, video(), { phase: "starting", ending: false });
    expect(cameraButton.disabled).toBe(true);
    cameraButton.click();
    expect(api!.setVideo).not.toHaveBeenCalled();
    paintBoth(camera, desktop, video(), { phase: "ending", ending: true });
    expect(cameraButton.disabled).toBe(true);
    paintBoth(camera, desktop, video());
    expect(cameraButton.disabled).toBe(false);
    expect(desktopButton.disabled).toBe(false);

    // Browser preview / older preload: no setVideo bridge -> buttons are hidden, not merely inert.
    const noBridge = setup(false);
    expect(noBridge.cameraButton.hidden).toBe(true);
    expect(noBridge.desktopButton.hidden).toBe(true);
    noBridge.camera.paint(video(), live);
    expect(noBridge.cameraButton.hidden).toBe(true);
    expect(noBridge.cameraButton.disabled).toBe(true);
    noBridge.cameraButton.click();
    expect(noBridge.camera.toggle(video(), live)).toBe(false);
  });
});
