// Pure geometry and crop helpers for the in-app Alt+A region picker.
export interface QuickShotCapture { dataUrl: string; width: number; height: number }
export interface QuickShotRect { x: number; y: number; width: number; height: number }
export interface QuickShotLayout { left: number; top: number; width: number; height: number; scale: number }

/** Decode the overlay's PNG data URL without fetch(): the app CSP allows connect-src only same-origin/WebSocket. */
export function quickShotBlobFromDataUrl(dataUrl: string): Blob {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) throw new Error("not a PNG data URL");
  const binary = atob(dataUrl.slice(prefix.length));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: "image/png" });
}

/** Where the full capture sits inside the app viewport when drawn with object-fit: contain. */
export function quickShotLayout(viewWidth: number, viewHeight: number, imageWidth: number, imageHeight: number): QuickShotLayout {
  const scale = Math.max(0.0001, Math.min(viewWidth / imageWidth, viewHeight / imageHeight));
  const width = imageWidth * scale, height = imageHeight * scale;
  return { left: (viewWidth - width) / 2, top: (viewHeight - height) / 2, width, height, scale };
}

/** Convert a drag in viewport pixels to an integer, clipped rectangle in original screenshot pixels. */
export function quickShotSelection(startX: number, startY: number, endX: number, endY: number, viewWidth: number, viewHeight: number, imageWidth: number, imageHeight: number): QuickShotRect | null {
  const view = quickShotLayout(viewWidth, viewHeight, imageWidth, imageHeight);
  const clampX = (x: number) => Math.max(view.left, Math.min(view.left + view.width, x));
  const clampY = (y: number) => Math.max(view.top, Math.min(view.top + view.height, y));
  const ax = (clampX(startX) - view.left) / view.scale, bx = (clampX(endX) - view.left) / view.scale;
  const ay = (clampY(startY) - view.top) / view.scale, by = (clampY(endY) - view.top) / view.scale;
  const x = Math.max(0, Math.floor(Math.min(ax, bx))), y = Math.max(0, Math.floor(Math.min(ay, by)));
  const right = Math.min(imageWidth, Math.ceil(Math.max(ax, bx))), bottom = Math.min(imageHeight, Math.ceil(Math.max(ay, by)));
  const width = right - x, height = bottom - y;
  return width >= 3 && height >= 3 ? { x, y, width, height } : null;
}

/** Crop the captured PNG to a fresh PNG Blob ready for the normal composer image attachment pipeline. */
export async function cropQuickShot(shot: QuickShotCapture, rect: QuickShotRect): Promise<Blob> {
  const image = new Image(); image.src = shot.dataUrl; await image.decode();
  const canvas = document.createElement("canvas"); canvas.width = rect.width; canvas.height = rect.height;
  const context = canvas.getContext("2d"); if (!context) throw new Error("canvas unavailable");
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("screenshot encode failed")), "image/png"));
}
