import { describe, expect, it, vi } from "vitest";
import { handleJarvisAction, JARVIS_VIDEO_BUSY, JARVIS_VIDEO_UNAVAILABLE, type JarvisActionRuntime } from "./jarvis-host-actions";

function runtime(overrides: Partial<ReturnType<JarvisActionRuntime["snapshot"]>> = {}, videoResult: Promise<boolean> = Promise.resolve(true)) {
  const snapshot = { running: true, ending: false, videoAvailable: true, videoReason: null as string | null, ...overrides };
  const deps = { setMuted: vi.fn(), hangUp: vi.fn(async () => {}), setVideo: vi.fn(() => videoResult), notify: vi.fn() };
  const api: JarvisActionRuntime = { snapshot: () => snapshot, ...deps };
  return { api, ...deps, snapshot };
}
const settle = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe("JarvisOrbHost action routing", () => {
  it("keeps mute and hang-up working, and ignores malformed actions", async () => {
    const run = runtime();
    expect(handleJarvisAction({ type: "mute", muted: true }, run.api)).toBe(true);
    expect(run.setMuted).toHaveBeenCalledWith(true);
    expect(handleJarvisAction({ type: "mute", muted: false }, run.api)).toBe(true);
    expect(run.setMuted).toHaveBeenLastCalledWith(false);
    run.snapshot.running = false;
    handleJarvisAction({ type: "mute", muted: true }, run.api);
    expect(run.setMuted).toHaveBeenCalledTimes(2); // not running: mute ignored
    expect(handleJarvisAction({ type: "hangup" }, run.api)).toBe(true);
    expect(run.hangUp).toHaveBeenCalledTimes(1);
    expect(handleJarvisAction(null, run.api)).toBe(false);
    expect(handleJarvisAction({ type: "nope" } as never, run.api)).toBe(false);
    expect(handleJarvisAction({ type: "video", source: "microphone", enabled: true } as never, run.api)).toBe(false);
    expect(handleJarvisAction({ type: "video", source: "camera", enabled: "yes" } as never, run.api)).toBe(false);
    expect(run.setVideo).not.toHaveBeenCalled();
  });

  it("routes Camera/Desktop on, off and switches to the call owner with real enabled values; the orb receives no optimistic state from here", async () => {
    const run = runtime();
    expect(handleJarvisAction({ type: "video", source: "camera", enabled: true }, run.api)).toBe(true);
    expect(run.setVideo).toHaveBeenLastCalledWith("camera", true);
    expect(handleJarvisAction({ type: "video", source: "desktop", enabled: true }, run.api)).toBe(true);
    expect(run.setVideo).toHaveBeenLastCalledWith("desktop", true);
    expect(handleJarvisAction({ type: "video", source: "desktop", enabled: false }, run.api)).toBe(true);
    expect(run.setVideo).toHaveBeenLastCalledWith("desktop", false);
    expect(handleJarvisAction({ type: "video", source: "camera", enabled: false }, run.api)).toBe(true);
    expect(run.setVideo).toHaveBeenLastCalledWith("camera", false);
    await settle();
    expect(run.notify).not.toHaveBeenCalled();
  });

  it("gives a clear notice and never calls setVideo when the call cannot switch or is ending/unavailable, including the real reason", async () => {
    const idle = runtime({ running: false });
    expect(handleJarvisAction({ type: "video", source: "camera", enabled: true }, idle.api)).toBe(false);
    expect(idle.notify).toHaveBeenLastCalledWith(JARVIS_VIDEO_UNAVAILABLE);
    expect(idle.setVideo).not.toHaveBeenCalled();
    const ending = runtime({ ending: true });
    expect(handleJarvisAction({ type: "video", source: "desktop", enabled: true }, ending.api)).toBe(false);
    expect(ending.setVideo).not.toHaveBeenCalled();
    expect(ending.notify).toHaveBeenCalledTimes(1);
    const unavailable = runtime({ videoAvailable: false, videoReason: "手动摄像头/桌面视频仅支持 MengBot 聚合实时通话" });
    expect(handleJarvisAction({ type: "video", source: "desktop", enabled: true }, unavailable.api)).toBe(false);
    expect(unavailable.setVideo).not.toHaveBeenCalled();
    expect(unavailable.notify).toHaveBeenLastCalledWith("手动摄像头/桌面视频仅支持 MengBot 聚合实时通话");
  });

  it("notifies when the switch is rejected or its promise rejects, without an unhandled rejection", async () => {
    let resolve!: (accepted: boolean) => void;
    const pending = new Promise<boolean>((r) => { resolve = r; });
    const rejected = runtime({}, pending);
    expect(handleJarvisAction({ type: "video", source: "camera", enabled: true }, rejected.api)).toBe(true);
    resolve(false);
    await settle();
    expect(rejected.notify).toHaveBeenLastCalledWith(JARVIS_VIDEO_BUSY);
    const broken = runtime({}, Promise.reject(new Error("transport closed")));
    expect(handleJarvisAction({ type: "video", source: "desktop", enabled: true }, broken.api)).toBe(true);
    await settle();
    expect(broken.notify).toHaveBeenLastCalledWith(JARVIS_VIDEO_BUSY);
  });
});
