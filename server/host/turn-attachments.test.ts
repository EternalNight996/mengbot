import { expect, it } from "vitest";
import { parkGeneratedMedia, settleParkedFiles } from "./turn-attachments.ts";

const image = { kind: "image" as const, path: "/a/one.png", mime: "image/png" };
const note = { kind: "audio" as const, path: "/a/two.mp3", mime: "audio/mpeg", text: "  the token is sk-live-abc  " };
const redact = (text: string) => text.replace(/sk-live-\w+/, "[redacted]");

const clip = {
  kind: "file" as const,
  path: "/a/generated-video-123.mp4",
  mime: "video/mp4",
  name: "generated-video-123.mp4",
  model: "gw-video-fast",
  modelLabel: "Gateway Video Fast",
  source: "mb" as const,
};
const picture = {
  kind: "image" as const,
  path: "/a/generated-image-123.png",
  mime: "image/png",
  model: "seedream-image-v5.5-pro",
  modelLabel: "Seedream 5.5 Pro",
  source: "mb" as const,
};

it("parks a generated clip with the model that made it, and keeps that metadata when the turn lands", () => {
  const parked = parkGeneratedMedia("video", clip, clip.path, clip.name);
  expect(parked).toEqual(clip);
  expect(settleParkedFiles([parked], false, redact).land).toEqual([clip]);
});

it("parks a generated picture with the model that made it, and keeps that metadata when the turn lands", () => {
  const parked = parkGeneratedMedia("image", picture, picture.path, "generated-image-123.png");
  expect(parked).toEqual(picture);
  expect(settleParkedFiles([parked], false, redact).land).toEqual([picture]);
});

it("keeps older pictures and clips without model metadata free of undefined fields", () => {
  expect(parkGeneratedMedia("image", { mime: "image/png" }, image.path, "one.png")).toEqual(image);
  expect(parkGeneratedMedia("video", { mime: "video/mp4" }, clip.path, clip.name)).toEqual({ kind: "file", path: clip.path, mime: "video/mp4", name: clip.name });
});

it("lands a failed turn's voice note with its images, its words kept as a redacted transcript", () => {
  expect(settleParkedFiles([image, note], false, redact)).toEqual({
    land: [image, { kind: "audio", path: "/a/two.mp3", mime: "audio/mpeg", text: "the token is [redacted]" }],
    discard: [],
  });
});

it("discards only the voice notes of a stopped turn", () => {
  expect(settleParkedFiles([image, note], true, redact)).toEqual({ land: [image], discard: [note] });
});

it("leaves no transcript on a note recorded without words", () => {
  expect(settleParkedFiles([{ ...note, text: "   " }], false, redact).land).toEqual([{ kind: "audio", path: "/a/two.mp3", mime: "audio/mpeg" }]);
});
