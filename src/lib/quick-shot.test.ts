import { describe, expect, it } from "vitest";
import { quickShotBlobFromDataUrl, quickShotLayout, quickShotSelection } from "./quick-shot";

describe("quick screenshot crop geometry", () => {
  it("maps drags through the object-fit: contain letterbox into source pixels", () => {
    const layout = quickShotLayout(1000, 500, 2000, 1000);
    expect(layout).toEqual({ left: 0, top: 0, width: 1000, height: 500, scale: 0.5 });
    expect(quickShotSelection(100, 50, 300, 200, 1000, 500, 2000, 1000)).toEqual({ x: 200, y: 100, width: 400, height: 300 });
  });
  it("supports reverse drags, clamping, and ignores accidental clicks", () => {
    expect(quickShotSelection(300, 200, 100, 50, 1000, 500, 2000, 1000)).toEqual({ x: 200, y: 100, width: 400, height: 300 });
    expect(quickShotSelection(-50, -50, 1200, 900, 1000, 500, 2000, 1000)).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
    expect(quickShotSelection(10, 10, 10.2, 10.2, 1000, 500, 2000, 1000)).toBeNull();
  });
  it("accounts for pillarboxing on a viewport narrower than the capture", () => {
    const layout = quickShotLayout(500, 500, 2000, 1000);
    expect(layout.left).toBe(0); expect(layout.top).toBe(125); expect(layout.height).toBe(250); expect(layout.width).toBe(500);
    expect(quickShotSelection(0, 125, 250, 375, 500, 500, 2000, 1000)).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
  });
  it("decodes the overlay PNG data URL without network fetch (CSP-safe)", async () => {
    // bytes 0x89 0x50 0x4e 0x47 are the PNG signature; only the decoder contract is under test here.
    const blob = quickShotBlobFromDataUrl("data:image/png;base64,iVBORw==");
    expect(blob.type).toBe("image/png");
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(() => quickShotBlobFromDataUrl("data:text/html;base64,QQ==")).toThrow();
  });
});
