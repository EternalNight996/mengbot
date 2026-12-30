// @vitest-environment happy-dom
// The message video is a bare native <video>: blob loading is automatic near the viewport, the first visible frame is
// a muted paused cover, and the browser's own controls handle play, full screen and download.
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILE_MAX_BYTES } from "@/lib/composer-attachments";
import { setLocale } from "@/lib/i18n";
import { AttachmentGallery, videoPreviewSeekTime, type GalleryFile } from "./AttachmentGallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = { threadId: "thread/one", messageId: "message two" };
const name = "generated-video-123.mp4";
const clip: GalleryFile = {
  path: "/data/attachments/" + name,
  name,
  private: true,
  mime: "video/mp4",
  model: "gw-video-fast",
  modelLabel: "Gateway Video Fast",
  source: "mb",
};
const endpoint = "/api/threads/thread%2Fone/messages/message%20two/file";

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let created: string[] = [];
let revoked: string[] = [];
let sequence = 0;

const flush = async () => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
};
const settle = async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); await flush(); });
};
const click = async (element: Element | null) => {
  expect(element).not.toBeNull();
  await act(async () => {
    (element as HTMLElement).click();
    await flush();
  });
};
const button = (label: string, within: ParentNode = document) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find((candidate) => candidate.getAttribute("aria-label") === label) ?? null;
const videoResponse = (bytes = "video bytes") => new Response(bytes, { headers: { "content-type": "video/mp4" } });
const jsonResponse = (body: unknown, status = 403) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

async function mount(files: GalleryFile[] = [clip]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(AttachmentGallery, { files, message }));
    await flush();
  });
  return host;
}
async function unmount() {
  if (!root) return;
  const mounted = root;
  root = null;
  await act(async () => { mounted.unmount(); await flush(); });
  host?.remove();
  host = null;
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(readonly callback: IntersectionObserverCallback, readonly options?: IntersectionObserverInit) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(target: Element) { this.targets.push(target); }
  unobserve(target: Element) { this.targets = this.targets.filter((candidate) => candidate !== target); }
  disconnect() { this.disconnected = true; }
  trigger(isIntersecting: boolean) {
    this.callback(this.targets.map((target) => ({ isIntersecting, target })) as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
  }
}

beforeEach(() => {
  setLocale("en");
  created = [];
  revoked = [];
  sequence = 0;
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("IntersectionObserver", undefined);
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      const url = "blob:test-" + (++sequence);
      created.push(url);
      return url;
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn((url: string) => { revoked.push(url); }),
  });
});

afterEach(async () => {
  await unmount();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("automatic native video preview", () => {
  it("loads by itself without IntersectionObserver, only through the authorized message route, and renders one bare native video", async () => {
    const fetcher = vi.fn(async () => videoResponse());
    vi.stubGlobal("fetch", fetcher);
    const view = await mount();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: clip.path }),
      signal: expect.any(AbortSignal),
    });
    const videos = Array.from(view.querySelectorAll("video"));
    expect(videos).toHaveLength(1);
    const video = videos[0]!;
    expect(video.getAttribute("src")).toBe("blob:test-1");
    expect(video.controls).toBe(true);
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.getAttribute("preload")).toBe("auto");
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(video.hasAttribute("disablepictureinpicture")).toBe(false);
    expect(video.hasAttribute("controlslist")).toBe(false);
    expect(video.playsInline || video.hasAttribute("playsinline")).toBe(true);
    expect(created).toEqual(["blob:test-1"]);

    // No custom chrome at all: no footer text, filename, model credit, duplicate file chip or custom buttons.
    expect(view.textContent?.trim()).toBe("");
    expect(view.querySelectorAll("button")).toHaveLength(0);
    expect(view.querySelector("[data-video-model]")).toBeNull();
    expect(video.getAttribute("aria-label")).toBe("Preview " + name);
    expect(view.innerHTML).not.toContain("Generated by");
    expect(view.innerHTML).not.toContain("Model not");
    expect(view.innerHTML).not.toContain("Save a copy");
    expect(view.innerHTML).not.toContain("Enlarge");
    expect(view.innerHTML).not.toContain("Download");
    expect(view.innerHTML).not.toContain("Full screen");
    expect(view.innerHTML).not.toContain("Attach");
  });

  it("renders clips with no model metadata identically through the native player", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    const legacy: GalleryFile = { path: "/data/attachments/older.mp4", name: "older.mp4", private: true, mime: "video/mp4" };
    const view = await mount([legacy]);
    const video = view.querySelector("video");
    expect(video?.getAttribute("src")).toBe("blob:test-1");
    expect(video?.controls).toBe(true);
    expect(view.textContent?.trim()).toBe("");
  });

  it("still loads one preview when StrictMode replays the mount effect", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(StrictMode, null, createElement(AttachmentGallery, { files: [clip], message })));
      await flush();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await flush();
    });
    expect(host.querySelectorAll("video")).toHaveLength(1);
    expect(host.querySelector("video")?.getAttribute("src")).toBe("blob:test-1");
    expect(created).toEqual(["blob:test-1"]);
  });

  it("shows a low-interference loading placeholder while the automatic preview fetch is in flight", async () => {
    const pending = deferred<Response>();
    const fetcher = vi.fn(async () => pending.promise);
    vi.stubGlobal("fetch", fetcher);
    const view = await mount();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector("[data-video-state]")?.getAttribute("data-video-state")).toBe("loading");
    expect(view.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Loading video…");
    expect(view.querySelectorAll("button")).toHaveLength(0);
    expect(view.textContent?.trim()).toBe("");
    await act(async () => { pending.resolve(videoResponse()); await flush(); });
    expect(view.querySelector("video")?.getAttribute("src")).toBe("blob:test-1");
    expect(view.querySelector("[data-video-state]")?.getAttribute("data-video-state")).toBe("preview");
  });

  it("refuses an automatic preview that is not video or exceeds the 25 MiB bound, without creating a blob URL", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not video", { headers: { "content-type": "text/html" } })));
    let view = await mount();
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("cannot be played");
    expect(button("Retry loading " + name, view)).not.toBeNull();
    expect(created).toEqual([]);
    await unmount();

    vi.stubGlobal("fetch", vi.fn(async () => new Response("video", {
      headers: { "content-type": "video/mp4", "content-length": String(FILE_MAX_BYTES + 1) },
    })));
    view = await mount();
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("25 MB");
    expect(button("Retry loading " + name, view)).not.toBeNull();
    expect(created).toEqual([]);
  });

  it("shows a server refusal, retries into the native player, and revokes its blob on unmount", async () => {
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({ error: "outside this conversation" }, 403) : videoResponse();
    });
    vi.stubGlobal("fetch", fetcher);
    const view = await mount();
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toBe("outside this conversation");
    const retry = button("Retry loading " + name, view);
    expect(retry?.textContent).toBe("Retry");
    await click(retry);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(view.querySelector('[role="alert"]')).toBeNull();
    expect(view.querySelector("video")?.getAttribute("src")).toBe("blob:test-1");
    expect(fetcher).toHaveBeenLastCalledWith(endpoint, expect.objectContaining({ method: "POST", body: JSON.stringify({ path: clip.path }) }));
    await unmount();
    expect(revoked).toContain("blob:test-1");
  });

  it("turns a decode error into a retry state, revokes the failed preview, and loads a fresh blob on retry", async () => {
    const fetcher = vi.fn(async () => videoResponse());
    vi.stubGlobal("fetch", fetcher);
    const view = await mount();
    const first = view.querySelector("video")!;
    expect(first.getAttribute("src")).toBe("blob:test-1");
    await act(async () => { first.dispatchEvent(new Event("error")); await flush(); });
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("cannot be played");
    expect(revoked).toContain("blob:test-1");
    const retry = button("Retry loading " + name, view);
    expect(retry).not.toBeNull();
    await click(retry);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const second = view.querySelector("video");
    expect(second?.getAttribute("src")).toBe("blob:test-2");
    expect(second?.controls).toBe(true);
    await unmount();
    expect(revoked).toContain("blob:test-2");
  });

  it("aborts an in-flight automatic preview when unmounted and never creates a blob URL afterwards", async () => {
    const pending = deferred<Response>();
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return pending.promise;
    });
    vi.stubGlobal("fetch", fetcher);
    await mount();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    await unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(videoResponse()); await flush(); });
    expect(created).toEqual([]);
    expect(revoked).toEqual([]);
  });
});

describe("muted cover frame and native playback", () => {
  const installMedia = (video: HTMLVideoElement, duration: number) => {
    let currentTime = 0;
    let writes = 0;
    Object.defineProperty(video, "duration", { configurable: true, get: () => duration });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => { currentTime = value; writes += 1; },
    });
    return { get currentTime() { return currentTime; }, get writes() { return writes; } };
  };

  it("seeks a muted paused cover to a representative frame on metadata/data, reveals it after seeked, and unmutes only on native play", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    const view = await mount();
    const video = view.querySelector("video")!;
    expect(video.controls).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.getAttribute("preload")).toBe("auto");
    const media = installMedia(video, 20);

    await act(async () => { video.dispatchEvent(new Event("loadedmetadata")); await flush(); });
    expect(media.currentTime).toBe(1);
    expect(media.writes).toBe(1);
    expect(video.className).toContain("opacity-0");
    await act(async () => { video.dispatchEvent(new Event("loadeddata")); await flush(); });
    expect(media.currentTime).toBe(1);
    expect(media.writes).toBe(1);
    await act(async () => { video.dispatchEvent(new Event("seeked")); await flush(); });
    expect(video.className).not.toContain("opacity-0");
    expect(view.querySelector('[role="status"]')).toBeNull();

    // Still silent and paused until the native play control is used; the same single element then starts with sound.
    expect(video.muted).toBe(true);
    expect(video.paused).toBe(true);
    await act(async () => { video.dispatchEvent(new Event("play")); await flush(); });
    expect(video.muted).toBe(false);
    expect(video.controls).toBe(true);
    expect(view.querySelectorAll("video")).toHaveLength(1);
    expect(view.querySelector("video")).toBe(video);
  });

  it("uses loadeddata alone when metadata was missed, and shows a frame immediately when duration is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    let view = await mount();
    let video = view.querySelector("video")!;
    let media = installMedia(video, 4);
    await act(async () => { video.dispatchEvent(new Event("loadeddata")); await flush(); });
    expect(media.currentTime).toBeCloseTo(0.4);
    expect(media.writes).toBe(1);
    await act(async () => { video.dispatchEvent(new Event("loadeddata")); video.dispatchEvent(new Event("loadedmetadata")); await flush(); });
    expect(media.writes).toBe(1);
    await act(async () => { video.dispatchEvent(new Event("seeked")); await flush(); });
    expect(video.className).not.toContain("opacity-0");
    await unmount();

    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    view = await mount();
    video = view.querySelector("video")!;
    media = installMedia(video, Number.NaN);
    await act(async () => { video.dispatchEvent(new Event("loadeddata")); await flush(); });
    expect(media.writes).toBe(0);
    expect(video.className).not.toContain("opacity-0");
    expect(view.querySelector('[role="status"]')).toBeNull();
  });

  it("does not drag playback back to the cover position if native play starts before the frame seek", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => videoResponse()));
    const view = await mount();
    const video = view.querySelector("video")!;
    const media = installMedia(video, 20);
    await act(async () => { video.dispatchEvent(new Event("play")); await flush(); });
    expect(video.muted).toBe(false);
    await act(async () => { video.dispatchEvent(new Event("loadedmetadata")); video.dispatchEvent(new Event("loadeddata")); await flush(); });
    expect(media.writes).toBe(0);
    expect(media.currentTime).toBe(0);
    expect(video.className).not.toContain("opacity-0");
    expect(video.controls).toBe(true);
  });

  it("computes the same safe representative time through the exported helper", () => {
    expect(videoPreviewSeekTime(20)).toBe(1);
    expect(videoPreviewSeekTime(4)).toBeCloseTo(0.4);
    expect(videoPreviewSeekTime(0)).toBe(0);
    expect(videoPreviewSeekTime(Number.NaN)).toBe(0);
  });
});

describe("IntersectionObserver-gated preview loading", () => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver as unknown as typeof IntersectionObserver);
  });

  it("waits until the card approaches the viewport, ignores non-intersecting callbacks, and loads once it intersects", async () => {
    const fetcher = vi.fn(async () => videoResponse());
    vi.stubGlobal("fetch", fetcher);
    const view = await mount();
    expect(FakeIntersectionObserver.instances).toHaveLength(1);
    const observer = FakeIntersectionObserver.instances[0]!;
    expect(observer.targets).toEqual([view.querySelector("[data-video-player]")]);
    expect(observer.options?.rootMargin).toBe("320px 0px");
    expect(fetcher).not.toHaveBeenCalled();
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector("[data-video-state]")?.getAttribute("data-video-state")).toBe("waiting");

    await act(async () => { observer.trigger(false); await flush(); });
    expect(fetcher).not.toHaveBeenCalled();
    expect(view.querySelector("video")).toBeNull();
    expect(view.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Video");

    await act(async () => { observer.trigger(true); await flush(); });
    expect(observer.disconnected).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(view.querySelector("video")?.getAttribute("src")).toBe("blob:test-1");
    await unmount();
    expect(revoked).toEqual(["blob:test-1"]);
  });

  it("disconnects without fetching when a card is scrolled past or unmounted before it intersects", async () => {
    const fetcher = vi.fn(async () => videoResponse());
    vi.stubGlobal("fetch", fetcher);
    await mount();
    const observer = FakeIntersectionObserver.instances[0]!;
    await unmount();
    expect(observer.disconnected).toBe(true);
    await act(async () => { observer.trigger(true); await flush(); });
    expect(fetcher).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it("rapidly scrolling several clips fetches only the intersecting one and releases its blob on unmount", async () => {
    const files: GalleryFile[] = ["one.mp4", "two.mp4", "three.mp4"].map((fileName) => ({
      path: "/data/attachments/" + fileName, name: fileName, private: true, mime: "video/mp4",
    }));
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => videoResponse());
    vi.stubGlobal("fetch", fetcher);
    const view = await mount(files);
    expect(FakeIntersectionObserver.instances).toHaveLength(3);
    const [first, second, third] = FakeIntersectionObserver.instances;
    await act(async () => { first!.trigger(false); await flush(); });
    await act(async () => { second!.trigger(true); await flush(); });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ path: "/data/attachments/two.mp4" });
    expect(second!.disconnected).toBe(true);
    expect(view.querySelectorAll("video")).toHaveLength(1);
    expect(view.querySelector("video")?.getAttribute("src")).toBe("blob:test-1");
    expect(first!.disconnected).toBe(false);
    expect(third!.disconnected).toBe(false);

    await unmount();
    for (const observer of [first!, second!, third!]) expect(observer.disconnected).toBe(true);
    expect(revoked).toEqual(["blob:test-1"]);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(created).toEqual(["blob:test-1"]);
  });
});
